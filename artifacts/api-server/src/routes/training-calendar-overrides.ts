import { ensureTrainingCalendarOverridesTable } from "../lib/training-calendar-storage";
import { createHash } from "node:crypto";
import { sessionTeamIds, trainingLocalDate, trainingProgramLeader, trainingSlotOnDate } from "@workspace/api-zod";
import { lockTrainingPrograms, programParticipants } from "../lib/joint-training-program";
import { Router, type IRouter } from "express";
import { and, eq, gte, inArray, lte, sql, or } from "drizzle-orm";
import {
  clubNotificationsTable,
  db,
  teamStaffAssignmentsTable,
  teamsTable,
  trainingCalendarOverridesTable,
  trainingSessionsTable,
} from "@workspace/db";
import { pushKeys } from '../lib/web-push';
import { requireAuth } from "../lib/auth";
import { normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";

const router: IRouter = Router();

const MANAGE_ROLES = ["admin", "presidente", "director", "technical_director"];
const VIEW_ROLES = [...MANAGE_ROLES, "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director"];
const SESSION_NOTE_MARKER = "[FTB_TRAINING_CALENDAR]";

function normalizeDate(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  return raw;
}

function normalizeTime(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function romeCalendarTime(date: string, time: string) {
  return sql`((${date}::date + ${time}::time) AT TIME ZONE 'Europe/Rome')`;
}

function appendCalendarNote(existing: string | null | undefined, message: string): string {
  const clean = String(existing ?? "").replace(new RegExp(`${SESSION_NOTE_MARKER}[\\s\\S]*$`), "").trim();
  return `${clean}${clean ? "\n" : ""}${SESSION_NOTE_MARKER} ${message}`.trim();
}

async function notifyClub(
  tx: Pick<typeof db, "insert" | "execute">,
  clubId: number, title: string, message: string, teamIds: number[],
) {
  const [notice] = await tx.insert(clubNotificationsTable).values({
    clubId, title, message, type: "calendar",
  }).returning({ id: clubNotificationsTable.id });
  if (teamIds.length) {
    await tx.execute(sql`
      INSERT INTO web_push_training_targets (notification_id, team_id)
      SELECT ${notice.id}, value::integer FROM jsonb_array_elements_text(${JSON.stringify(teamIds)}::jsonb)
    `);
  }
}

async function syncPreparedSession(params: {
  clubId: number;
  teamId: number;
  originalDate: string;
  originalStartTime: string;
  status: "note" | "moved" | "cancelled" | "joined";
  newDate?: string | null;
  newStartTime?: string | null;
  newEndTime?: string | null;
  restoreCancelled?: boolean;
  location?: string | null;
  notes?: string | null;
}, reader: Pick<typeof db, "select" | "update"> = db) {
  const start = romeCalendarTime(params.originalDate, params.originalStartTime);
  const sessions = await reader
    .select()
    .from(trainingSessionsTable)
    .where(
      and(
        eq(trainingSessionsTable.clubId, params.clubId),
        eq(trainingSessionsTable.teamId, params.teamId),
        eq(trainingSessionsTable.sessionKind, "regular"),
        params.restoreCancelled ? inArray(trainingSessionsTable.status, ["cancelled", "canceled"]) : undefined,
        sql`date_trunc('minute', ${trainingSessionsTable.scheduledAt}) = ${start}`,
      ),
    );
  if (sessions.length === 0) return;

  for (const session of sessions) {
    if ((params.status === "moved" || params.status === "joined") && params.newDate && params.newStartTime) {
      const label = params.status === "joined" ? "Allenamento congiunto" : "Allenamento spostato";
      await reader
        .update(trainingSessionsTable)
        .set({
          scheduledAt: romeCalendarTime(params.newDate, params.newStartTime),
          ...(params.newEndTime ? { durationMinutes: sql`extract(epoch FROM (${params.newEndTime}::time - ${params.newStartTime}::time)) / 60` } : {}),
          ...(params.restoreCancelled ? { status: "scheduled" } : {}),
          location: params.location ?? session.location,
          notes: appendCalendarNote(
            session.notes,
            `${label} dalla segreteria dal ${params.originalDate} ${params.originalStartTime} al ${params.newDate} ${params.newStartTime}.${params.notes ? ` Note: ${params.notes}` : ""}`,
          ),
        })
        .where(eq(trainingSessionsTable.id, session.id));
      continue;
    }
    if (params.status === "note") {
      await reader
        .update(trainingSessionsTable)
        .set({
          ...(params.restoreCancelled ? { status: "scheduled", location: params.location ?? session.location } : {}),
          notes: appendCalendarNote(
            session.notes,
            `${params.restoreCancelled ? "Allenamento ripristinato dalla segreteria" : "Nota segreteria calendario"} allenamento del ${params.originalDate} ${params.originalStartTime}.${params.notes ? ` Note: ${params.notes}` : ""}`,
          ),
        })
        .where(eq(trainingSessionsTable.id, session.id));
      continue;
    }
    await reader
      .update(trainingSessionsTable)
      .set({
        status: "cancelled",
        notes: appendCalendarNote(
          session.notes,
          `Allenamento eliminato dal calendario dalla segreteria: seduta da riassegnare.${params.notes ? ` Note: ${params.notes}` : ""}`,
        ),
      })
      .where(eq(trainingSessionsTable.id, session.id));
  }
}

router.get("/training-calendar-overrides", requireAuth, async (req, res): Promise<void> => {
  await ensureTrainingCalendarOverridesTable();
  const role = normalizeSessionRole(req.session.role);
  if (!VIEW_ROLES.includes(role)) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const from = normalizeDate(req.query.from);
  const to = normalizeDate(req.query.to);
  const section = String(req.query.section ?? "").trim();
  if (!from || !to) {
    res.status(400).json({ error: "Intervallo date non valido" });
    return;
  }

  const clubId = req.session.clubId!;
  // Opt-in read-only projection for the session calendar. Other consumers retain their response.
  const calendarTeamId = req.query.calendarTeamId === undefined ? null : Number(req.query.calendarTeamId);
  if (calendarTeamId !== null) {
    if (!Number.isInteger(calendarTeamId) || calendarTeamId <= 0) { res.status(400).json({ error: "Squadra non valida" }); return; }
    const [team] = await db.select().from(teamsTable).where(and(eq(teamsTable.id, calendarTeamId), eq(teamsTable.clubId, clubId)));
    const sections = await resolveAllowedClubSections(req, section || undefined);
    if (!team || (sections && !sections.includes(team.clubSection))) { res.status(403).json({ error: "Squadra non accessibile" }); return; }
    if (["coach", "fitness_coach", "athletic_director"].includes(role) && team.coachId !== req.session.userId) {
      const [assignment] = await db.select({ id: teamStaffAssignmentsTable.id }).from(teamStaffAssignmentsTable)
        .where(and(eq(teamStaffAssignmentsTable.clubId, clubId), eq(teamStaffAssignmentsTable.teamId, calendarTeamId), eq(teamStaffAssignmentsTable.userId, req.session.userId!)));
      if (!assignment) { res.status(403).json({ error: "Squadra non assegnata" }); return; }
    }
    const changes = await db.select().from(trainingCalendarOverridesTable).where(and(
      eq(trainingCalendarOverridesTable.clubId, clubId),
      or(eq(trainingCalendarOverridesTable.teamId, calendarTeamId), eq(trainingCalendarOverridesTable.targetTeamId, calendarTeamId)),
      or(and(gte(trainingCalendarOverridesTable.originalDate, from), lte(trainingCalendarOverridesTable.originalDate, to)),
        and(gte(trainingCalendarOverridesTable.newDate, from), lte(trainingCalendarOverridesTable.newDate, to)),
        and(gte(trainingCalendarOverridesTable.targetDate, from), lte(trainingCalendarOverridesTable.targetDate, to))),
    ));
    res.json(changes.filter(row => row.teamId === calendarTeamId || row.status === "joined").map(row => {
      const own = row.teamId === calendarTeamId;
      return {
        id: row.id, status: row.status, location: row.location,
        originalDate: own ? row.originalDate : null,
        originalStartTime: own ? row.originalStartTime : null,
        originalEndTime: own ? row.originalEndTime : null,
        newDate: own ? row.newDate : row.targetDate ?? row.newDate,
        newStartTime: own ? row.newStartTime : row.targetStartTime ?? row.newStartTime,
        newEndTime: own ? row.newEndTime : row.targetEndTime ?? row.newEndTime,
      };
    }));
    return;
  }
  const rows = await db
    .select()
    .from(trainingCalendarOverridesTable)
    .where(
      and(
        eq(trainingCalendarOverridesTable.clubId, clubId),
        gte(trainingCalendarOverridesTable.originalDate, from),
        lte(trainingCalendarOverridesTable.originalDate, to),
      ),
    );

  let filtered = rows;
  if (section) {
    const teams = await db
      .select({ id: teamsTable.id })
      .from(teamsTable)
      .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, section)));
    const ids = new Set(teams.map((t) => t.id));
    filtered = filtered.filter((row) => ids.has(row.teamId));
  }

  if (["coach", "fitness_coach", "athletic_director"].includes(role)) {
    const assignments = await db
      .select({ teamId: teamStaffAssignmentsTable.teamId })
      .from(teamStaffAssignmentsTable)
      .where(and(eq(teamStaffAssignmentsTable.clubId, clubId), eq(teamStaffAssignmentsTable.userId, req.session.userId!)));
    const ids = new Set(assignments.map((a) => a.teamId));
    filtered = filtered.filter((row) => ids.has(row.teamId));
  }

  res.json(filtered);
});

router.post("/training-calendar-overrides", requireAuth, async (req, res): Promise<void> => {
  await ensureTrainingCalendarOverridesTable();
  const role = normalizeSessionRole(req.session.role);
  const restoreCancelled = req.body?.restoreCancelled === true;
  if (!(restoreCancelled ? CLOSURE_ROLES : MANAGE_ROLES).includes(role)) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }

  const teamId = Number(req.body?.teamId);
  const originalDate = normalizeDate(req.body?.originalDate);
  const originalStartTime = normalizeTime(req.body?.originalStartTime);
  const originalEndTime = normalizeTime(req.body?.originalEndTime);
  const rawStatus = String(req.body?.status ?? "note");
  const status =
    rawStatus === "cancelled"
      ? "cancelled"
      : rawStatus === "moved"
        ? "moved"
        : rawStatus === "joined"
          ? "joined"
          : "note";
  const needsTarget = status === "moved" || status === "joined";
  const newDate = needsTarget ? normalizeDate(req.body?.newDate) : null;
  const newStartTime = needsTarget ? normalizeTime(req.body?.newStartTime) : null;
  const newEndTime = needsTarget ? normalizeTime(req.body?.newEndTime) : null;
  const targetTeamId = status === "joined" ? Number(req.body?.targetTeamId) : null;
  const targetDate = status === "joined" ? normalizeDate(req.body?.targetDate) : null;
  const targetStartTime = status === "joined" ? normalizeTime(req.body?.targetStartTime) : null;
  const targetEndTime = status === "joined" ? normalizeTime(req.body?.targetEndTime) : null;
  const location = String(req.body?.location ?? "").trim() || null;
  const notes = String(req.body?.notes ?? "").trim() || null;

  if (!Number.isInteger(teamId) || teamId <= 0 || !originalDate || !originalStartTime || !originalEndTime) {
    res.status(400).json({ error: "Dati allenamento non validi" });
    return;
  }
  if (needsTarget && (!newDate || !newStartTime || !newEndTime || (restoreCancelled && newEndTime <= newStartTime))) {
    res.status(400).json({ error: "Nuova data e orario sono obbligatori" });
    return;
  }
  if (status === "joined" && (!Number.isInteger(targetTeamId) || !targetDate || !targetStartTime || !targetEndTime)) {
    res.status(400).json({ error: "Allenamento da congiungere non valido" });
    return;
  }

  const clubId = req.session.clubId!;
  const [team] = await db
    .select({ id: teamsTable.id, name: teamsTable.name, clubId: teamsTable.clubId })
    .from(teamsTable)
    .where(eq(teamsTable.id, teamId));
  if (!team || team.clubId !== clubId) {
    res.status(404).json({ error: "Squadra non trovata" });
    return;
  }
  if (restoreCancelled) {
    const sections = await resolveAllowedClubSections(req, undefined);
    const [scope] = await db.select({ section:teamsTable.clubSection }).from(teamsTable).where(eq(teamsTable.id,teamId));
    if ((status !== "note" && status !== "moved") || (sections && !sections.includes(scope.section))) {
      res.status(403).json({ error:"Ripristino non autorizzato per questa annata." }); return;
    }
  }
  if (status === "joined" && targetTeamId) {
    const [targetTeam] = await db
      .select({ id: teamsTable.id, clubId: teamsTable.clubId })
      .from(teamsTable)
      .where(eq(teamsTable.id, targetTeamId));
    if (!targetTeam || targetTeam.clubId !== clubId) {
      res.status(404).json({ error: "Squadra di destinazione non trovata" });
      return;
    }
  }

  const [existing] = await db
    .select()
    .from(trainingCalendarOverridesTable)
    .where(
      and(
        eq(trainingCalendarOverridesTable.clubId, clubId),
        eq(trainingCalendarOverridesTable.teamId, teamId),
        eq(trainingCalendarOverridesTable.originalDate, originalDate),
        eq(trainingCalendarOverridesTable.originalStartTime, originalStartTime),
      ),
    );

  const programTeams=await db.select().from(teamsTable).where(eq(teamsTable.clubId,clubId));
  const sourceProgram=trainingProgramLeader(programTeams.find(team=>team.id===teamId)?.trainingSchedule,originalDate);
  if(sourceProgram){res.status(409).json({error:"Questa squadra segue un programma congiunto: modifica l'appuntamento della squadra di riferimento."});return;}
  if((status==="moved"||status==="joined")&&newDate){const before=programParticipants(programTeams,teamId,originalDate,originalStartTime),after=programParticipants(programTeams,teamId,newDate,newStartTime??"");if(before.some(id=>!after.includes(id))||after.some(id=>!before.includes(id))){res.status(409).json({error:"La modifica attraversa una variazione del programma congiunto. Gestisci prima le annate da Squadre."});return;}}
  const values = {
    clubId,
    teamId,
    createdByUserId: req.session.userId ?? null,
    originalDate,
    originalStartTime,
    originalEndTime,
    status,
    newDate,
    newStartTime,
    newEndTime,
    targetTeamId,
    targetDate,
    targetStartTime,
    targetEndTime,
    location,
    notes,
  };

  const row = await db.transaction(async tx => {
    const [saved] = existing
      ? await tx.update(trainingCalendarOverridesTable).set(values)
          .where(and(eq(trainingCalendarOverridesTable.id,existing.id),
            restoreCancelled ? eq(trainingCalendarOverridesTable.status,"cancelled") : undefined)).returning()
      : restoreCancelled ? [] : await tx.insert(trainingCalendarOverridesTable).values(values).returning();
    if (!saved) return null;
    await syncPreparedSession({
      clubId, teamId, originalDate, originalStartTime, status, newDate, newStartTime,
      newEndTime: restoreCancelled ? newEndTime : null, location, notes, restoreCancelled,
    }, tx);
    return saved;
  });
  if (!row) { res.status(409).json({ error:"La seduta non risulta più annullata. Aggiorna il calendario." }); return; }

  const title =
    restoreCancelled ? "Allenamento ripristinato" : status === "moved"
      ? "Allenamento spostato"
      : status === "joined"
        ? "Allenamento congiunto"
        : status === "cancelled"
          ? "Allenamento annullato"
          : "Nota allenamento";
  const message =
    status === "moved"
      ? `${team.name}: allenamento del ${originalDate} ${originalStartTime} spostato al ${newDate} ${newStartTime}.${location ? ` Luogo: ${location}.` : ""}${notes ? ` Note: ${notes}` : ""}`
      : status === "joined"
        ? `${team.name}: allenamento del ${originalDate} ${originalStartTime} congiunto al ${newDate} ${newStartTime}.${location ? ` Luogo: ${location}.` : ""}${notes ? ` Note: ${notes}` : ""}`
        : status === "cancelled"
          ? `${team.name}: allenamento del ${originalDate} ${originalStartTime} annullato.${notes ? ` Note: ${notes}` : ""}`
          : restoreCancelled ? `${team.name}: allenamento del ${originalDate} alle ${originalStartTime} ripristinato.${notes ? ` Note: ${notes}` : ""}`
          : `${team.name}: nota sull'allenamento del ${originalDate} ${originalStartTime}.${notes ? ` Note: ${notes}` : ""}`;
  const familyTeamIds = status === "note" && !restoreCancelled ? [] : [...new Set([teamId, ...programParticipants(programTeams, teamId, originalDate, originalStartTime)])];
  if (familyTeamIds.length) await pushKeys();
  await db.transaction(tx => notifyClub(tx, clubId, title, message, familyTeamIds));

  res.status(201).json(row);
});

const CLOSURE_ROLES = [...MANAGE_ROLES, "secretary", "sporting_director"];
const weekdays = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];

function calendarDay(value: unknown) {
  const day = normalizeDate(value);
  if (!day) return null;
  const date = new Date(day + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date : null;
}

router.post("/training-calendar-overrides/closure", requireAuth, async (req, res): Promise<void> => {
  if (!CLOSURE_ROLES.includes(normalizeSessionRole(req.session.role))) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const from = calendarDay(req.body?.from), to = calendarDay(req.body?.to);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  const teamIds: unknown[] = Array.isArray(req.body?.teamIds) ? req.body.teamIds : [];
  if (!from || !to || to < from || to.getTime() - from.getTime() > 92 * 86400000 ||
      !reason || reason.length > 240 || !teamIds.length ||
      teamIds.some(id => !Number.isSafeInteger(id) || Number(id) <= 0)) {
    res.status(400).json({ error: "Indica un periodo fino a 93 giorni, le annate e un motivo." });
    return;
  }

  await ensureTrainingCalendarOverridesTable();
  const clubId = req.session.clubId!;
  const fromDay = from.toISOString().slice(0, 10), toDay = to.toISOString().slice(0, 10);
  const inPeriod = (day: string | null) => !!day && day >= fromDay && day <= toDay;
  await pushKeys();
  const result = await db.transaction(async tx => {
    const teams = await lockTrainingPrograms(tx, clubId);
    const names = new Map(teams.map(team => [team.id, team.name]));
    const selected = new Set(teamIds as number[]);
    if ([...selected].some(id => !names.has(id))) return { forbidden: true } as const;

    const changes = await tx.select().from(trainingCalendarOverridesTable).where(and(
      eq(trainingCalendarOverridesTable.clubId, clubId),
      or(
        and(gte(trainingCalendarOverridesTable.originalDate, fromDay), lte(trainingCalendarOverridesTable.originalDate, toDay)),
        and(gte(trainingCalendarOverridesTable.newDate, fromDay), lte(trainingCalendarOverridesTable.newDate, toDay)),
        and(gte(trainingCalendarOverridesTable.targetDate, fromDay), lte(trainingCalendarOverridesTable.targetDate, toDay)),
      ),
    ));
    const slotKey = (teamId: number, date: string, start: string) => [teamId, date, start].join("|");
    const overrides = new Map(changes.map(row => [slotKey(row.teamId, row.originalDate, row.originalStartTime), row]));
    type Occurrence = { teamId: number; date: string; start: string; end: string; participants: number[] };
    const plan = new Map<string, Occurrence>();
    const joinedSlots = new Map<string, number>();
    const savedIds = new Map<string, number[]>();
    function add(teamId: number, date: string, start: string, end: string, participants: number[]) {
      const key = slotKey(teamId, date, start);
      if (overrides.get(key)?.status === "cancelled") return;
      const previous = plan.get(key);
      plan.set(key, { teamId, date, start, end, participants: [...new Set([...(previous?.participants ?? []), ...participants])] });
    }

    for (let day = new Date(from); day <= to; day.setUTCDate(day.getUTCDate() + 1)) {
      const date = day.toISOString().slice(0, 10);
      for (const team of teams) {
        if (team.seasonTrainingStartDate && team.seasonTrainingStartDate > date) continue;
        if (team.officialTrainingEndDate && team.officialTrainingEndDate < date) continue;
        for (const slot of team.trainingSchedule ?? []) {
          const start = normalizeTime(slot.startTime), end = normalizeTime(slot.endTime);
          const weekday = slot.day.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
          if (!start || !end || weekday !== weekdays[day.getUTCDay()] || slot.jointTeamId || !trainingSlotOnDate(slot, date)) continue;
          if (["moved", "joined"].includes(overrides.get(slotKey(team.id, date, start))?.status ?? "")) continue;
          add(team.id, date, start, end, programParticipants(teams, team.id, date, start));
        }
      }
    }

    for (const change of changes) {
      if (change.status === "moved" && change.newDate && inPeriod(change.newDate) && change.newStartTime && change.newEndTime) {
        add(change.teamId, change.newDate, change.newStartTime, change.newEndTime,
          programParticipants(teams, change.teamId, change.newDate, change.newStartTime));
      }
      if (change.status === "joined" && change.targetTeamId && change.targetDate && inPeriod(change.targetDate) && change.targetStartTime && change.targetEndTime) {
        joinedSlots.set(slotKey(change.teamId, change.targetDate, change.targetStartTime), change.targetTeamId);
        add(change.targetTeamId, change.targetDate, change.targetStartTime, change.targetEndTime,
          [...programParticipants(teams, change.targetTeamId, change.targetDate, change.targetStartTime), change.teamId]);
      }
    }

    const sessions = await tx.select().from(trainingSessionsTable).where(and(
      eq(trainingSessionsTable.clubId, clubId),
      eq(trainingSessionsTable.sessionKind, "regular"),
      sql`${trainingSessionsTable.scheduledAt} >= ${romeCalendarTime(fromDay, "00:00")}`,
      sql`${trainingSessionsTable.scheduledAt} < (${toDay}::date + 1)::timestamp AT TIME ZONE 'Europe/Rome'`,
    ));
    const clock = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
    for (const session of sessions) {
      if (!session.teamId || ["cancelled", "canceled"].includes(session.status)) continue;
      const date = trainingLocalDate(session.scheduledAt), start = clock.format(session.scheduledAt);
      const end = clock.format(new Date(session.scheduledAt.getTime() + (session.durationMinutes ?? 90) * 60000));
      const teamId = joinedSlots.get(slotKey(session.teamId, date, start)) ?? session.teamId;
      const key = slotKey(teamId, date, start);
      add(teamId, date, start, plan.get(key)?.end ?? end, sessionTeamIds(session.teamId, session.notes));
      savedIds.set(key, [...(savedIds.get(key) ?? []), session.id]);
    }

    const affected = [...plan.values()].filter(item => item.participants.some(id => selected.has(id)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.teamId - b.teamId);
    const preview = affected.map(item => ({
      ...item, participants: [...item.participants].sort((a, b) => a - b),
      teams: item.participants.map(id => names.get(id)).filter(Boolean).sort(),
    }));
    const snapshot = affected.map(item => (savedIds.get(slotKey(item.teamId, item.date, item.start)) ?? []).sort((a, b) => a - b));
    const signature = createHash("sha256").update(JSON.stringify([clubId, fromDay, toDay, reason, preview, snapshot])).digest("hex");
    if (typeof req.body?.confirmation !== "string") return { preview, signature } as const;
    if (req.body.confirmation !== signature) return { changed: true } as const;
    if (!affected.length) return { count: 0 } as const;

    // Avoid overwriting a different event moved out of the same original slot.
    if (affected.some(item => ["moved", "joined"].includes(overrides.get(slotKey(item.teamId, item.date, item.start))?.status ?? ""))) {
      return { changed: true } as const;
    }

    for (const item of affected) {
      const existing = overrides.get(slotKey(item.teamId, item.date, item.start));
      const values = {
        clubId, teamId: item.teamId, createdByUserId: req.session.userId ?? null,
        originalDate: item.date, originalStartTime: item.start, originalEndTime: item.end,
        status: "cancelled", notes: reason,
      };
      if (existing) {
        await tx.update(trainingCalendarOverridesTable).set(values).where(eq(trainingCalendarOverridesTable.id, existing.id));
      } else {
        await tx.insert(trainingCalendarOverridesTable).values(values);
      }
      const ids = savedIds.get(slotKey(item.teamId, item.date, item.start)) ?? [];
      if (ids.length) {
        await tx.update(trainingSessionsTable).set({ status: "cancelled" })
          .where(and(eq(trainingSessionsTable.clubId, clubId), inArray(trainingSessionsTable.id, ids)));
      }
    }
    await notifyClub(tx, clubId, "Allenamenti sospesi", `${fromDay} – ${toDay}: ${reason}`,
      [...new Set(affected.flatMap(item => item.participants))]);
    return { count: affected.length } as const;
  });
  if ("forbidden" in result) { res.status(403).json({ error: "Una o più annate non appartengono alla società." }); return; }
  if ("changed" in result) { res.status(409).json({ error: "Il calendario è cambiato o contiene uno spostamento in conflitto. Rivedi l’anteprima." }); return; }
  res.json(result);
});

export default router;
