import { PLAYER_REQUEST_PENDING, PLAYER_REQUEST_APPROVED, PLAYER_REQUEST_REJECTED, PLAYER_REQUEST_REVOKED } from "../lib/player-request-notifications";
import { ensureTrainingCalendarOverridesTable } from "../lib/training-calendar-storage";
import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, teamsTable, playersTable, matchesTable, trainingSessionsTable, trainingAttendancesTable, teamStaffAssignmentsTable, clubNotificationsTable } from "@workspace/db";
import { isArchivedPlayer, sessionTeamIds, trainingLocalDate, trainingSlotOnDate } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { normalizeSessionRole } from "../lib/club-scope";
import { ensurePlayerLoans } from "../lib/player-loans";
import { supplementalTrainingTeam } from "../lib/training-roster-policy";
import { matchKickoff } from "../lib/callup-rules";
import { ensureTournamentDayStorage, resolveTournamentDay, tournamentGamePlan } from "../lib/tournament-day-callups";
import { ensureCallupRulesStorage, notifyChild, sqlRows } from "../lib/callup-rule-storage";
import { splitPublicNotesAndPlan } from "../lib/match-plan-notes";
import { sessionTeamScope } from "../lib/session-team-scope";

const router: IRouter = Router();
const reviewers = ["sporting_director", "technical_director"];
const allowed = [...reviewers, "coach"];
const weekdayNames = ["domenica","lunedi","martedi","mercoledi","giovedi","venerdi","sabato"];
const clock = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
const keyOf = (date: Date) => trainingLocalDate(date) + "|" + clock.format(date);
const positive = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type RequestRow = {
  id: number; playerId: number; primaryTeamId: number; supplementalTeamId: number;
  requesterId: number; kind: "training" | "match"; eventId: number; state: string; day: string; deadline: Date | string; primarySessionId?: number | null;
};

async function coaches(tx: Tx, club: number, teamId: number) {
  const [team] = await tx.select({ coachId: teamsTable.coachId }).from(teamsTable)
    .where(and(eq(teamsTable.clubId, club), eq(teamsTable.id, teamId)));
  const assigned = await tx.select({ userId: teamStaffAssignmentsTable.userId }).from(teamStaffAssignmentsTable)
    .where(and(eq(teamStaffAssignmentsTable.clubId, club), eq(teamStaffAssignmentsTable.teamId, teamId)));
  return [...new Set([team?.coachId, ...assigned.map(item => item.userId)].filter((id): id is number => typeof id === "number"))];
}

async function eventContext(tx: Tx, clubId: number, playerId: number, kind: RequestRow["kind"], eventId: number) {
  const [player] = await tx.select().from(playersTable).where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, playerId)));
  const supplemental = supplementalTrainingTeam(player?.notes ?? null);
  if (!player?.teamId || !supplemental || supplemental === player.teamId || player.isTest || isArchivedPlayer(player)) return null;
  const [primary] = await tx.select().from(teamsTable).where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, player.teamId)));
  const [supplementalTeam] = await tx.select({ id: teamsTable.id }).from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, supplemental)));
  if (!primary || !supplementalTeam) return null;
  let at: Date | null, duration = 90, title: string;
  if (kind === "training") {
    const [session] = await tx.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId, clubId), eq(trainingSessionsTable.id, eventId)));
    if (!session || session.sessionKind !== "regular" || ["cancelled","canceled"].includes(session.status)) return null;
    const ids = sessionTeamIds(session.teamId, session.notes);
    if (!ids.includes(supplemental) || ids.includes(primary.id)) return null;
    at = session.scheduledAt;
    duration = session.durationMinutes ?? 90;
    title = session.title;
  } else {
    const [match] = await tx.select().from(matchesTable).where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.id, eventId), eq(matchesTable.teamId, supplemental)));
    if (!match) return null;
    at = matchKickoff(match);
    title = match.opponent;
  }
  if (!at || at <= new Date()) return null;

  const day = trainingLocalDate(at);
  const start = new Date(day + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - 7);
  const from = start.toISOString().slice(0, 10);
  const sessions = await tx.select().from(trainingSessionsTable).where(and(
    eq(trainingSessionsTable.clubId, clubId), eq(trainingSessionsTable.sessionKind, "regular"), sessionTeamScope(primary.id),
    sql`(${trainingSessionsTable.scheduledAt} AT TIME ZONE 'Europe/Rome')::date BETWEEN ${from}::date AND ${day}::date`,
    sql`${trainingSessionsTable.status} NOT IN ('cancelled', 'canceled')`,
  ));
  const changes = sqlRows<{ date: string; start: string; status: string; newDate: string | null; newStart: string | null; newEnd: string | null }>(await tx.execute(sql`
    SELECT original_date::text AS date, original_start_time AS start, status,
      new_date::text AS "newDate", new_start_time AS "newStart", new_end_time AS "newEnd"
    FROM training_calendar_overrides WHERE club_id=${clubId} AND team_id=${primary.id}
      AND (original_date BETWEEN ${from}::date AND ${day}::date OR new_date BETWEEN ${from}::date AND ${day}::date)
  `));
  const excluded = new Set(changes.filter(change => ["cancelled","moved","joined"].includes(change.status)).map(change => change.date + "|" + change.start));
  const slots = new Map<string, { start: Date; end: Date; sessionId: number | null }>();
  for (const session of sessions) {
    if (excluded.has(keyOf(session.scheduledAt))) continue;
    slots.set(keyOf(session.scheduledAt), { start: session.scheduledAt,
      end: new Date(session.scheduledAt.getTime() + (session.durationMinutes ?? 90) * 60000), sessionId: session.id });
  }
  async function addSlot(date: string, fromTime: string, toTime: string) {
    if (!/^\d{2}:\d{2}$/.test(fromTime) || !/^\d{2}:\d{2}$/.test(toTime) || fromTime >= toTime || slots.has(date + "|" + fromTime)) return;
    const [slot] = sqlRows<{ start: Date | string; end: Date | string }>(await tx.execute(sql`
      SELECT ((${date}::date + ${fromTime}::time) AT TIME ZONE 'Europe/Rome') AS start,
        ((${date}::date + ${toTime}::time) AT TIME ZONE 'Europe/Rome') AS "end"
    `));
    slots.set(date + "|" + fromTime, { start: new Date(slot.start), end: new Date(slot.end), sessionId: null });
  }
  for (const current = new Date(start); current.toISOString().slice(0,10) <= day; current.setUTCDate(current.getUTCDate() + 1)) {
    const date = current.toISOString().slice(0,10);
    if (primary.seasonTrainingStartDate && primary.seasonTrainingStartDate > date ||
        primary.officialTrainingEndDate && primary.officialTrainingEndDate < date) continue;
    for (const slot of primary.trainingSchedule ?? []) {
      const weekday = slot.day.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
      if (weekday !== weekdayNames[current.getUTCDay()] || !trainingSlotOnDate(slot,date) || excluded.has(date + "|" + slot.startTime)) continue;
      await addSlot(date, slot.startTime, slot.endTime);
    }
  }
  for (const change of changes) {
    if (["moved","joined"].includes(change.status) && change.newDate && change.newStart && change.newEnd && !excluded.has(change.newDate + "|" + change.newStart)) {
      await addSlot(change.newDate, change.newStart, change.newEnd);
    }
  }

  const preceding = [...slots.values()].filter(slot => slot.end <= at).sort((a,b) => b.end.getTime() - a.end.getTime());
  const overlaps = [...slots.values()].filter(slot => slot.start < new Date(at.getTime() + duration * 60000) && slot.end > at);
  if (kind === "training" && (overlaps.length > 1 || overlaps.some(slot => !slot.sessionId))) return null;
  const primarySession = kind === "training" ? overlaps[0] : undefined;
  const deadline = kind === "match" ? preceding[0]?.end : new Date(Math.min(at.getTime(), primarySession?.start.getTime() ?? at.getTime()));
  if (!deadline) return null;
  return { player, primary, supplemental, deadline, day, title, primarySessionId: primarySession?.sessionId ?? null };
}

router.get("/player-event-requests", requireAuth, async (req, res) => {
  const { clubId, userId } = req.session;
  const role = normalizeSessionRole(req.session.role);
  if (!clubId || !userId || !allowed.includes(role)) { res.sendStatus(403); return; }
  await ensurePlayerLoans();
  const kind = req.query.kind;
  const eventId = Number(req.query.eventId);
  const rows = await db.transaction(async tx => {
    const assigned = reviewers.includes(role) ? null : [
      ...await tx.select({ id: teamsTable.id }).from(teamsTable).where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.coachId, userId))),
      ...await tx.select({ id: teamStaffAssignmentsTable.teamId }).from(teamStaffAssignmentsTable)
        .where(and(eq(teamStaffAssignmentsTable.clubId, clubId), eq(teamStaffAssignmentsTable.userId, userId))),
    ].map(item => item.id);
    return sqlRows(await tx.execute(sql`
      SELECT r.id, r.kind, r.event_id AS "eventId", r.player_id AS "playerId",
        r.primary_team_id AS "primaryTeamId", r.supplemental_team_id AS "supplementalTeamId",
        (p.last_name || ' ' || p.first_name) AS player, a.name AS "primaryTeam", b.name AS "supplementalTeam",
        r.event_day::text AS day, r.deadline,
        CASE WHEN r.state='pending' AND r.deadline < now() THEN 'expired' ELSE r.state END AS state
      FROM player_event_requests r
      JOIN players p ON p.id=r.player_id JOIN teams a ON a.id=r.primary_team_id JOIN teams b ON b.id=r.supplemental_team_id
      WHERE r.club_id=${clubId}
        AND ${assigned === null ? sql`true` : assigned.length
          ? sql`(r.primary_team_id IN (${sql.join(assigned.map(id => sql`${id}`), sql`,`)}) OR r.supplemental_team_id IN (${sql.join(assigned.map(id => sql`${id}`), sql`,`)}))`
          : sql`false`}
        AND ${positive(eventId) && kind === "training" ? sql`r.kind='training' AND (r.event_id=${eventId} OR r.primary_session_id=${eventId})` : sql`true`}
        AND ${positive(eventId) && kind === "match" ? sql`r.kind='match'` : sql`true`}
      ORDER BY r.created_at DESC LIMIT 200
    `));
  });
  res.json(rows);
});

router.post("/player-event-requests", requireAuth, async (req, res) => {
  const { clubId, userId } = req.session;
  const kind = req.body?.kind;
  const playerId = Number(req.body?.playerId), eventId = Number(req.body?.eventId);
  if (!clubId || !userId || normalizeSessionRole(req.session.role) !== "coach") { res.sendStatus(403); return; }
  if (!(kind === "training" || kind === "match") || !positive(playerId) || !positive(eventId)) { res.sendStatus(400); return; }
  await Promise.all([ensurePlayerLoans(), ensureTrainingCalendarOverridesTable()]);
  const result = await db.transaction(async tx => {
    const event = await eventContext(tx, clubId, playerId, kind, eventId);
    if (!event || !(await coaches(tx, clubId, event.supplemental)).includes(userId)) return { code: 409, error: "Giocatore, impegno o allenamento di riferimento non disponibili." };
    if (event.deadline < new Date()) return { code: 409, error: "Il termine per questa richiesta è già scaduto." };
    const [created] = sqlRows<{ id: number }>(await tx.execute(sql`
      INSERT INTO player_event_requests (club_id,player_id,primary_team_id,supplemental_team_id,requester_id,kind,event_id,primary_session_id,event_day,deadline)
      VALUES (${clubId},${playerId},${event.primary.id},${event.supplemental},${userId},${kind},${eventId},${event.primarySessionId},${event.day}::date,${event.deadline.toISOString()}::timestamptz)
      ON CONFLICT (club_id,kind,event_id,player_id) WHERE state <> 'revoked' DO NOTHING RETURNING id
    `));
    if (!created) return { code: 409, error: "Esiste già una richiesta per questo impegno." };
    await tx.insert(clubNotificationsTable).values({
      clubId, type:"calendar", title:PLAYER_REQUEST_PENDING,
      message:`${event.player.firstName} ${event.player.lastName} · ${event.title} · ${event.day}. Apri Richieste giocatori nel cruscotto.`,
      targetAudience:"roles", targetRoles:reviewers, createdByUserId:userId,
    });
    return { code: 201, id: created.id };
  });
  res.status(result.code).json(result);
});

/** Preserve every other player's draft choices when the loan is revoked. */
function removePlayerFromPlannedLineups(plan: Record<string, unknown>, playerId: number): typeof plan {
  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean);
    if (!value || typeof value !== "object") return value;
    const input = value as Record<string, unknown>;
    const result = Object.fromEntries(Object.entries(input).map(([key, item]) => [key, clean(item)]));
    if (Array.isArray(input.lineupPlayerIds)) {
      const index = input.lineupPlayerIds.indexOf(playerId);
      result.lineupPlayerIds = input.lineupPlayerIds.filter(id => id !== playerId);
      if (index >= 0 && typeof input.lineupStarterCount === "number" && index < input.lineupStarterCount) result.lineupStarterCount = input.lineupStarterCount - 1;
    }
    for (const key of ["lineupPositions", "rotationLocks"]) {
      if (result[key] && typeof result[key] === "object") delete (result[key] as Record<string, unknown>)[String(playerId)];
    }
    for (const key of ["lineupGoalkeeperId", "matchGoalkeeperId"]) if (result[key] === playerId) result[key] = null;
    return result;
  };
  return clean(plan) as typeof plan;
}

router.patch("/player-event-requests/:id", requireAuth, async (req, res) => {
  const { clubId, userId } = req.session;
  const id = Number(req.params.id), state = req.body?.state;
  if (!clubId || !userId || !reviewers.includes(normalizeSessionRole(req.session.role))) { res.sendStatus(403); return; }
  if (!positive(id) || !(state === "approved" || state === "rejected" || state === "revoked")) { res.sendStatus(400); return; }
  await Promise.all([ensurePlayerLoans(), ensureTrainingCalendarOverridesTable(), ensureCallupRulesStorage()]);
  if (state === "revoked") await ensureTournamentDayStorage();
  const [revocationTarget] = state === "revoked" ? sqlRows<{eventId:number}>(await db.execute(sql`
    SELECT event_id AS "eventId" FROM player_event_requests WHERE id=${id} AND club_id=${clubId} AND kind='match' AND state='approved'
  `)) : [];
  const [revocationMatch] = revocationTarget ? await db.select().from(matchesTable)
    .where(and(eq(matchesTable.id,revocationTarget.eventId), eq(matchesTable.clubId,clubId))) : [];
  const revocationDay = revocationMatch && tournamentGamePlan(revocationMatch).tournamentDay ? await resolveTournamentDay(revocationMatch) : null;
  const result = await db.transaction(async tx => {
    const [row] = sqlRows<RequestRow>(await tx.execute(sql`
      SELECT id, player_id AS "playerId", primary_team_id AS "primaryTeamId", supplemental_team_id AS "supplementalTeamId",
        requester_id AS "requesterId", kind, event_id AS "eventId", state, event_day::text AS day, deadline, primary_session_id AS "primarySessionId"
      FROM player_event_requests WHERE id=${id} AND club_id=${clubId} FOR UPDATE
    `));
    if (state === "revoked") {
      if (!row || row.state !== "approved") return { code:409, error:"La richiesta non è approvata." };
      if (row.day < trainingLocalDate(new Date())) return { code:409, error:"L’impegno è già passato. Lo storico resta disponibile." };
      if (row.kind === "training") {
        await tx.execute(sql`SELECT id FROM training_sessions WHERE id IN (${row.eventId}, ${row.primarySessionId ?? row.eventId}) FOR UPDATE`);
        const [recorded] = sqlRows<{ id: number }>(await tx.execute(sql`SELECT id FROM training_attendances
          WHERE club_id=${clubId} AND training_session_id=${row.eventId} AND player_id=${row.playerId}
            AND coalesce(notes,'') NOT LIKE 'Genitore:%' LIMIT 1`));
        if (recorded) return { code:409, error:"L’altro allenatore ha già registrato l’appello. Correggi il registro prima di revocare." };
        if (row.primarySessionId) await tx.execute(sql`DELETE FROM training_attendances
          WHERE club_id=${clubId} AND training_session_id=${row.primarySessionId} AND player_id=${row.playerId}
            AND status='requested' AND notes='Richiesta squadra supplementare approvata'`);
      } else {
        const [anchor] = await tx.select().from(matchesTable).where(and(eq(matchesTable.id,row.eventId), eq(matchesTable.clubId,clubId)));
        if (anchor && (tournamentGamePlan(anchor).postMatchReport || (matchKickoff(anchor)?.getTime() ?? Infinity) <= Date.now())) return {code:409,error:"La partita è già iniziata o ha un resoconto."};
        const day = revocationDay;
        const other = day ? sqlRows<{id:number}>(await tx.execute(sql`SELECT id FROM player_event_requests WHERE club_id=${clubId}
          AND player_id=${row.playerId} AND supplemental_team_id=${row.supplementalTeamId} AND event_day=${row.day}::date
          AND kind='match' AND state='approved' AND id<>${id} LIMIT 1`)) : [];
        const targets = day ? other.length ? [] : day.games : anchor ? [anchor] : [];
        for (const target of [...targets].sort((a,b)=>a.id-b.id)) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('match-callups'), ${target.id})`);
        let published = false;
        for (const target of targets) {
          const [match] = await tx.select().from(matchesTable).where(and(eq(matchesTable.id,target.id), eq(matchesTable.clubId,clubId))).for("update");
          if (!match) continue;
          const parsed = splitPublicNotesAndPlan(match.notes);
          const plan = (match.matchPlan ?? parsed.plan) as Record<string, unknown> | null;
          const kickoff = matchKickoff(match);
          if (plan?.postMatchReport || (kickoff && kickoff <= new Date())) continue;
          if (plan) await tx.update(matchesTable).set({ matchPlan:removePlayerFromPlannedLineups(plan,row.playerId), notes:parsed.publicNotes })
            .where(and(eq(matchesTable.id,match.id),eq(matchesTable.clubId,clubId)));
          await tx.execute(sql`UPDATE call_ups SET status='not_called' WHERE match_id=${match.id} AND player_id=${row.playerId}
            AND lower(coalesce(status,'')) NOT IN ('available','unavailable','availability','absent','declined','not_called')`);
          const [publication] = sqlRows<{ snapshot: Record<string, unknown> }>(await tx.execute(sql`SELECT snapshot FROM match_callup_publications WHERE match_id=${match.id}`));
          published ||= Boolean(publication?.snapshot?.[row.playerId]);
        }
        if (day && !other.length) {
          const [record] = sqlRows<{playerIds:number[];snapshot:Record<string,unknown>}>(await tx.execute(sql`SELECT player_ids AS "playerIds",snapshot FROM tournament_day_callups
            WHERE club_id=${clubId} AND team_id=${day.teamId} AND tournament_key=${day.key} AND day=${day.day}::date FOR UPDATE`));
          if (record) {
            published ||= Boolean(record.snapshot?.[row.playerId]);
            await tx.execute(sql`UPDATE tournament_day_callups SET player_ids=${JSON.stringify(record.playerIds.filter(playerId=>playerId!==row.playerId))}::jsonb,
              updated_at=now() WHERE club_id=${clubId} AND team_id=${day.teamId} AND tournament_key=${day.key} AND day=${day.day}::date`);
          }
        }
        if (published) await notifyChild(tx,{clubId,playerId:row.playerId,type:"match_callup_status",title:"Aggiornamento convocazione",message:"La richiesta per la squadra supplementare è stata revocata. Consulta le convocazioni aggiornate."});
      }
      await tx.execute(sql`UPDATE player_event_requests SET state='revoked', revoked_by=${userId}, revoked_at=now() WHERE id=${id} AND club_id=${clubId}`);
      const recipients = [...new Set([row.requesterId, ...await coaches(tx, clubId, row.primaryTeamId), ...await coaches(tx, clubId, row.supplementalTeamId)])];
      await tx.insert(clubNotificationsTable).values({clubId,type:"calendar",createdByUserId:userId,targetAudience:"users",targetUserIds:recipients,targetRoles:["coach"],title:PLAYER_REQUEST_REVOKED,message:"Richiesta revocata. Il giocatore torna disponibile per la sua annata, salvo gli altri vincoli di disponibilità."});
      return {code:200,state};
    }
    if (!row || row.state !== "pending" || row.requesterId === userId) return { code: 409, error: "Richiesta non più in attesa." };
    const event = await eventContext(tx, clubId, row.playerId, row.kind, row.eventId);
    if (state === "approved" && (!event || event.deadline <= new Date() || new Date(row.deadline) <= new Date() || event.day !== row.day || event.primary.id !== row.primaryTeamId || event.supplemental !== row.supplementalTeamId)) {
      return { code: 409, error: "Termine scaduto o impegno modificato. La richiesta non può essere approvata." };
    }
    if (state === "approved" && event?.primarySessionId) {
      await tx.execute(sql`SELECT id FROM training_sessions WHERE id=${event.primarySessionId} FOR UPDATE`);
      const [existing] = sqlRows<{ id: number }>(await tx.execute(sql`
        SELECT id FROM training_attendances WHERE club_id=${clubId} AND player_id=${row.playerId}
          AND training_session_id=${event.primarySessionId} AND coalesce(notes,'') NOT LIKE 'Genitore:%'
        ORDER BY id LIMIT 1
      `));
      if (existing) return { code: 409, error: "L’appello della squadra principale è già stato registrato per questo giocatore." };
      await tx.insert(trainingAttendancesTable).values({
        trainingSessionId:event.primarySessionId, playerId:row.playerId, clubId, status:"requested",
        notes:"Richiesta squadra supplementare approvata",
      });
    }
    await tx.execute(sql`
      UPDATE player_event_requests SET state=${state}, reviewer_id=${userId}, reviewed_at=now(),
        primary_session_id=${event?.primarySessionId ?? null}
      WHERE id=${id} AND club_id=${clubId}
    `);
    const recipients = [...new Set([row.requesterId, ...await coaches(tx, clubId, row.primaryTeamId)])];
    await tx.insert(clubNotificationsTable).values({
      clubId, type:"calendar", createdByUserId:userId, targetAudience:"users", targetUserIds:recipients, targetRoles:["coach"],
      title: state === "approved" ? PLAYER_REQUEST_APPROVED : PLAYER_REQUEST_REJECTED,
      message: event ? `${event.player.firstName} ${event.player.lastName} · ${event.title} · ${event.day}` : "Consulta lo storico delle richieste giocatori nel cruscotto.",
    });
    return { code: 200, state };
  });
  res.status(result.code).json(result);
});

export default router;
