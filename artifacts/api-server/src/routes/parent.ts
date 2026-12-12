import { ensureFamilyEventStorage, eventPartyKeys } from "../lib/family-event-storage";
import { ensureParentTournamentAvailability, tournamentMatchScope } from "../lib/parent-tournament-availability";
import { motorTestHistory } from "../lib/motor-test-storage";
import { readPlayerPhoto, supplementalTrainingTeam } from "../lib/training-roster-policy";
import { staffAttendance } from "../lib/attendance-notifications";
import { childNotificationScope, ensureCallupRulesStorage } from "../lib/callup-rule-storage";
import { parseDocumentUpload } from "../lib/document-upload";
import { parentKitRows } from "../lib/warehouse-kit";
import {buildMatchRotationSummary,parentPublicMatch,defaultRotationCapacity} from "@workspace/api-zod";
import { trainingLocalDate, trainingSlotOnDate } from "@workspace/api-zod";
import { ensureTrainingCalendarOverridesTable } from "./training-calendar-overrides";
import { activeTrainingGroup, programParticipants } from "../lib/joint-training-program";
import { calendarParentMessage } from "../lib/parent-calendar-communication";
import { sessionTeamScope, sessionTeamIds } from "../lib/session-team-scope";
import { overlaySharedTrainingRows, trainingReplyMatches } from "@workspace/api-zod";
import { ensureParentTrainingAvailabilityTable } from "../lib/training-availability";
import { Router, type IRouter } from "express";
import { clubWideAppointment } from "../lib/calendar-appointment-scope";
import { ensureParentDelegateSecurityColumns } from "../lib/parent-delegate-access";
import { normalizeParentAccessCode, validateParentAccessCode } from "@workspace/api-zod";
import bcrypt from "bcryptjs";
import {
  pool, db, clubsTable, playersTable, teamsTable,
  trainingSessionsTable, trainingCalendarOverridesTable, matchesTable, callUpsTable,
  trainingAttendancesTable, equipmentAssignmentsTable,
  playerPaymentsTable, playerDocumentsTable,
  platformAnnouncementsTable, parentNotificationsTable,
  calendarExtraEventsTable,
  playerFitnessDataTable,
  playerParentDelegatesTable,
  teamStaffAssignmentsTable, clubNotificationsTable,
} from "@workspace/db";
import { eq, and, gte, lte, asc, desc, or, inArray, isNull, ne, sql, getTableColumns } from "drizzle-orm";
import { parentPlayedMinutes, parentTrainingOccurrence, parentTrainingType, type ParentActivity, type ParentTrainingActivity } from "@workspace/api-zod";

const router: IRouter = Router();

function requireParentSession(req: any, res: any, next: any) {
  if (req.session.role !== "parent" || !req.session.clubId) {
    res.status(403).json({ error: "Parent session required" });
    return;
  }
  next();
}

function requireAdminSession(req: any, res: any, next: any) {
  if (!req.session.userId || !req.session.clubId || !["admin", "presidente"].includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Admin required" });
    return;
  }
  next();
}

function getParentPlayerId(req: any): number | null {
  const id = Number(req.session.parentPlayerId ?? 0);
  return Number.isFinite(id) && id > 0 ? id : null;
}

function getParentDelegateId(req: any): number | null {
  const id = Number(req.session.parentDelegateId ?? 0);
  return Number.isFinite(id) && id > 0 ? id : null;
}

let ensuredParentAvailabilityColumns = false;


async function ensureParentAvailabilityColumns() {
  if (ensuredParentAvailabilityColumns) return;
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_status TEXT`);
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_reason TEXT`);
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_notes TEXT`);
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_updated_at TIMESTAMPTZ`);
  ensuredParentAvailabilityColumns = true;
}


const PARENT_AVAILABILITY_REASONS = new Set(["illness", "catechism", "family", "other"]);

type ParentAvailabilityMeta = {
  status: string;
  parent_availability_status: string | null;
  parent_availability_reason: string | null;
  parent_availability_notes: string | null;
  parent_availability_updated_at: Date | string | null;
};

function sqlRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown })?.rows;
  return Array.isArray(rows) ? rows as T[] : [];
}

function parentAvailabilityReasonLabel(reason?: string | null) {
  if (reason === "illness") return "malattia";
  if (reason === "catechism") return "catechismo";
  if (reason === "family") return "motivi familiari";
  if (reason === "other") return "altro";
  return null;
}

function parentAvailabilityDeadline(matchDate: Date) {
  const deadline = new Date(trainingLocalDate(matchDate) + "T12:00:00Z");
  deadline.setUTCDate(deadline.getUTCDate() - ((deadline.getUTCDay() - 3 + 7) % 7 || 7));
  const offset = new Intl.DateTimeFormat("en", {timeZone:"Europe/Rome",timeZoneName:"shortOffset"}).formatToParts(deadline).find(part=>part.type==="timeZoneName")?.value;
  return new Date(deadline.toISOString().slice(0,10) + "T23:59:59.999" + (offset === "GMT+2" ? "+02:00" : "+01:00"));
}

function parentTrainingAvailabilityDeadline(scheduledAt: Date) {
  return scheduledAt;
}

function isParentTrainingAvailabilityRecord(record?: { status?: string | null; notes?: string | null } | null) {
  if (!record) return true;
  const status = String(record.status ?? "").toLowerCase();
  const notes = String(record.notes ?? "");
  return ["requested", "absent"].includes(status) && notes.startsWith("Genitore:");
}

function isCoachCallupStatus(status?: string | null) {
  const value = String(status ?? "").toLowerCase();
  return !["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(value);
}

const TRAINING_DAY_INDEX: Record<string, number> = {
  lunedi: 1,
  lunedì: 1,
  martedi: 2,
  martedì: 2,
  mercoledi: 3,
  mercoledì: 3,
  giovedi: 4,
  giovedì: 4,
  venerdi: 5,
  venerdì: 5,
  sabato: 6,
  domenica: 0,
};

function normalizeTrainingDay(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function generateParentTrainingCalendar(team: typeof teamsTable.$inferSelect, fromDate: Date, days = 45) {
  const schedule = Array.isArray(team.trainingSchedule) ? team.trainingSchedule : [];
  const startLimit = team.seasonTrainingStartDate ? new Date(`${team.seasonTrainingStartDate}T00:00:00`) : null;
  const endLimit = team.officialTrainingEndDate ? new Date(`${team.officialTrainingEndDate}T23:59:59`) : null;
  const rows: Array<Record<string, unknown>> = [];

  for (let offset = 0; offset < days; offset += 1) {
    const date = new Date(fromDate);
    date.setHours(0, 0, 0, 0);
    date.setDate(fromDate.getDate() + offset);
    if (startLimit && date < startLimit) continue;
    if (endLimit && date > endLimit) continue;

    for (const slot of schedule) {
      if (slot.jointTeamId || !trainingSlotOnDate(slot,localDateKey(date))) continue;
      const dayIndex = TRAINING_DAY_INDEX[normalizeTrainingDay(slot.day)];
      if (dayIndex === undefined || date.getDay() !== dayIndex) continue;
      const startTime = String(slot.startTime ?? "").trim() || "00:00";
      const endTime = String(slot.endTime ?? "").trim() || null;
      const dateKey = localDateKey(date);
      rows.push({
        id: `${team.id}-${dateKey}-${startTime}`,
        source: "team_training_schedule",
        title: "Allenamento",
        teamId: team.id,
        teamName: team.name,
        day: slot.day,
        date: dateKey,
        startTime,
        endTime,
        scheduledAt: `${dateKey}T${startTime}:00`,
        campo: slot.campo ?? null,
        lockerRoom: (slot as { lockerRoom?: string | null }).lockerRoom ?? null,
      });
    }
  }

  return rows.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt))).slice(0, 30);
}

function parentRosterPlayer(player: typeof playersTable.$inferSelect, parentPlayerId: number | null) {
  const isOwnChild = parentPlayerId === player.id;
  return {
    id: player.id,
    teamId: player.teamId,
    firstName: player.firstName,
    lastName: player.lastName,
    position: player.position,
    jerseyNumber: player.jerseyNumber,
    available: player.available,
    isOwnChild,
    ...(isOwnChild
      ? {
        dateOfBirth: player.dateOfBirth,
        status: player.status,
        unavailabilityReason: player.unavailabilityReason,
        expectedReturn: player.expectedReturn,
        medicalCertificateExpiry: player.medicalCertificateExpiry,
        registrationStatus: player.registrationStatus,
        registered: player.registered,
        shuttleService: player.shuttleService,
        shuttleRoute: player.shuttleRoute,
        shuttleDirection: player.shuttleDirection,
      }
      : {}),
  };
}

const PLAYER_META_MARKER = "[FTB_PLAYER_META]";
const ATTENDANCE_META_PREFIX = "[FTB_ATTENDANCE_META]";

router.get("/parent/access-code", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentDelegateId = getParentDelegateId(req);
  if (!parentDelegateId) {
    res.status(403).json({ error: "Delegato genitore non collegato" });
    return;
  }
  await ensureParentDelegateSecurityColumns();
  const [delegate] = await db
    .select()
    .from(playerParentDelegatesTable)
    .where(and(
      eq(playerParentDelegatesTable.clubId, clubId),
      eq(playerParentDelegatesTable.id, parentDelegateId),
      eq(playerParentDelegatesTable.isActive, true),
    ));
  if (!delegate) {
    res.status(404).json({ error: "Delegato non trovato" });
    return;
  }
  res.json({
    hasPersonalAccessCode: Boolean(delegate.personalAccessCodeHash),
    personalAccessCodeSetAt: delegate.personalAccessCodeSetAt ?? null,
    resetRequestedAt: delegate.resetRequestedAt ?? null,
    firstName: delegate.firstName,
    lastName: delegate.lastName,
    relation: delegate.relation,
  });
});

router.post("/parent/access-code", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentDelegateId = getParentDelegateId(req);
  if (!parentDelegateId) {
    res.status(403).json({ error: "Delegato genitore non collegato" });
    return;
  }
  const currentCode = normalizeParentAccessCode(req.body?.currentCode);
  const newCode = normalizeParentAccessCode(req.body?.newCode);
  const validationError = validateParentAccessCode(newCode);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }
  if (currentCode && currentCode === newCode) {
    res.status(400).json({ error: "La nuova chiave deve essere diversa dalla chiave attuale." });
    return;
  }
  await ensureParentDelegateSecurityColumns();
  const [delegate] = await db
    .select()
    .from(playerParentDelegatesTable)
    .where(and(
      eq(playerParentDelegatesTable.clubId, clubId),
      eq(playerParentDelegatesTable.id, parentDelegateId),
      eq(playerParentDelegatesTable.isActive, true),
    ));
  if (!delegate) {
    res.status(404).json({ error: "Delegato non trovato" });
    return;
  }
  if (newCode === delegate.accessCode) {
    res.status(400).json({ error: "La chiave personale deve essere diversa dal codice iniziale/reset." });
    return;
  }

  const hasPersonalCode = Boolean(delegate.personalAccessCodeHash);
  if (hasPersonalCode) {
    if (!currentCode) {
      res.status(400).json({ error: "Inserisci la chiave attuale." });
      return;
    }
    const currentMatchesPersonal = await bcrypt.compare(currentCode, delegate.personalAccessCodeHash!);
    const currentMatchesEmergencyReset = Boolean(delegate.resetRequestedAt) && currentCode === delegate.accessCode;
    if (!currentMatchesPersonal && !currentMatchesEmergencyReset) {
      res.status(401).json({ error: "Chiave attuale non valida." });
      return;
    }
  } else if (currentCode !== delegate.accessCode) {
    res.status(401).json({ error: "Codice iniziale non valido." });
    return;
  }
  const clubDelegates = await db
    .select()
    .from(playerParentDelegatesTable)
    .where(and(
      eq(playerParentDelegatesTable.clubId, clubId),
      eq(playerParentDelegatesTable.isActive, true),
    ));
  for (const clubDelegate of clubDelegates) {
    if (clubDelegate.id !== delegate.id && clubDelegate.accessCode === newCode) {
      res.status(400).json({ error: "Questa chiave non e disponibile." });
      return;
    }
    if (clubDelegate.id !== delegate.id && clubDelegate.personalAccessCodeHash) {
      const duplicatePersonalCode = await bcrypt.compare(newCode, clubDelegate.personalAccessCodeHash);
      if (duplicatePersonalCode) {
        res.status(400).json({ error: "Questa chiave non e disponibile." });
        return;
      }
    }
  }

  const personalAccessCodeHash = await bcrypt.hash(newCode, 10);
  const [updated] = await db
    .update(playerParentDelegatesTable)
    .set({
      personalAccessCodeHash,
      personalAccessCodeSetAt: new Date(),
      resetRequestedAt: null,
    })
    .where(and(
      eq(playerParentDelegatesTable.clubId, clubId),
      eq(playerParentDelegatesTable.id, parentDelegateId),
      eq(playerParentDelegatesTable.isActive, true),
      eq(playerParentDelegatesTable.accessCode, delegate.accessCode),
      delegate.personalAccessCodeHash === null
        ? isNull(playerParentDelegatesTable.personalAccessCodeHash)
        : eq(playerParentDelegatesTable.personalAccessCodeHash, delegate.personalAccessCodeHash),
    ))
    .returning();

  if (!updated) {
    res.status(409).json({ error: "La chiave è cambiata. Accedi di nuovo e riprova." });
    return;
  }
  res.json({
    hasPersonalAccessCode: true,
    personalAccessCodeSetAt: updated.personalAccessCodeSetAt ?? null,
    resetRequestedAt: null,
  });
});

router.post("/parent/access-code/reset-request", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentDelegateId = getParentDelegateId(req);
  if (!parentDelegateId) {
    res.status(403).json({ error: "Delegato genitore non collegato" });
    return;
  }
  await ensureParentDelegateSecurityColumns();
  const [updated] = await db
    .update(playerParentDelegatesTable)
    .set({ resetRequestedAt: new Date() })
    .where(and(
      eq(playerParentDelegatesTable.clubId, clubId),
      eq(playerParentDelegatesTable.id, parentDelegateId),
      eq(playerParentDelegatesTable.isActive, true),
    ))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Delegato non trovato" });
    return;
  }
  res.json({ resetRequestedAt: updated.resetRequestedAt });
});

function stripMetaFromNotes(raw?: string | null): string {
  const full = String(raw ?? "").trim();
  if (!full.startsWith(PLAYER_META_MARKER)) return full;
  const nextNewLineIdx = full.indexOf("\n");
  return nextNewLineIdx >= 0 ? full.slice(nextNewLineIdx + 1).trim() : "";
}

function parseAttendanceConduct(raw?: string | null): "ottima" | "buona" | "discreta" | "insufficiente" | null {
  const line = String(raw ?? "").split(/\r?\n/).find((item) => item.startsWith(ATTENDANCE_META_PREFIX));
  if (!line) return null;
  try {
    const parsed = JSON.parse(line.slice(ATTENDANCE_META_PREFIX.length).trim()) as { conduct?: unknown };
    const conduct = parsed?.conduct;
    return conduct === "ottima" || conduct === "buona" || conduct === "discreta" || conduct === "insufficiente" ? conduct : null;
  } catch {
    return null;
  }
}

function normalizeDisciplineCards(matchPlan: unknown): Array<{ playerId: number; cardType: string; reason: string; notes?: string | null }> {
  const source = matchPlan && typeof matchPlan === "object" ? (matchPlan as { disciplineCards?: unknown }) : null;
  if (!Array.isArray(source?.disciplineCards)) return [];
  return source.disciplineCards
    .map((item) => {
      const card = item as { playerId?: unknown; cardType?: unknown; reason?: unknown; notes?: unknown };
      return {
        playerId: Number(card.playerId),
        cardType: String(card.cardType ?? "giallo"),
        reason: String(card.reason ?? "altro"),
        notes: card.notes == null ? null : String(card.notes),
      };
    })
    .filter((card) => Number.isFinite(card.playerId) && card.playerId > 0);
}

router.get("/parent/children", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  const now = new Date();

  if (parentPlayerId) {
    const [player] = await db.select().from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, parentPlayerId)));
    if (!player) {
      res.json([]);
      return;
    }
    const [team] = player.teamId
      ? await db.select().from(teamsTable).where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, player.teamId)))
      : [null];
    if (!team) {
      res.json([{ id: 0, name: "Senza squadra", players: [parentRosterPlayer(player, parentPlayerId)], nextTraining: null, nextMatch: null }]);
      return;
    }
    const programTeams = await db.select({
      id: teamsTable.id, name: teamsTable.name, clubSection: teamsTable.clubSection,
      seasonId: teamsTable.seasonId, trainingSchedule: teamsTable.trainingSchedule,
      seasonTrainingStartDate: teamsTable.seasonTrainingStartDate, officialTrainingEndDate: teamsTable.officialTrainingEndDate,
    }).from(teamsTable).where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, team.clubSection)));
    const rosterTeamIds = activeTrainingGroup(programTeams, team, trainingLocalDate(now));
    const rosterTeams = programTeams.filter(item => rosterTeamIds.includes(item.id)).map(({ id, name }) => ({ id, name }));
    const teamPlayers = await db.select().from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), inArray(playersTable.teamId, rosterTeamIds)))
      .orderBy(asc(playersTable.lastName), asc(playersTable.firstName));
    const nextTraining = (await parentTrainingCalendarForTeam(team, now)).filter(row => !["cancelled", "relocated"].includes(String(row.status))).slice(0, 1);
    const nextMatch = await db.select().from(matchesTable)
      .where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.teamId, team.id), gte(matchesTable.date, now)))
      .orderBy(asc(matchesTable.date)).limit(1);
    res.json([{ ...team, rosterTeams, players: teamPlayers.map((item) => parentRosterPlayer(item, parentPlayerId)), nextTraining: nextTraining[0] ?? null, nextMatch: nextMatch[0] ?? null }]);
    return;
  }

  const teams = await db.select().from(teamsTable).where(eq(teamsTable.clubId, clubId)).orderBy(asc(teamsTable.name));

  const enriched = await Promise.all(teams.map(async (team) => {
    const players = await db.select().from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), eq(playersTable.teamId, team.id)))
      .orderBy(asc(playersTable.lastName));

    const nextTraining = (await parentTrainingCalendarForTeam(team, now)).filter(row => !["cancelled", "relocated"].includes(String(row.status))).slice(0, 1);

    const nextMatch = await db.select().from(matchesTable)
      .where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.teamId, team.id), gte(matchesTable.date, now)))
      .orderBy(asc(matchesTable.date)).limit(1);

    return { ...team, players: players.map((item) => parentRosterPlayer(item, parentPlayerId)), nextTraining: nextTraining[0] ?? null, nextMatch: nextMatch[0] ?? null };
  }));

  res.json(enriched);
});

async function parentTrainingCalendarForTeam(team:typeof teamsTable.$inferSelect,fromDate:Date) {
 const rows=generateParentTrainingCalendar(team,fromDate);
 const sessions=await db.select({teamId:trainingSessionsTable.teamId,notes:trainingSessionsTable.notes,status:trainingSessionsTable.status,objectives:trainingSessionsTable.objectives,scheduledAt:trainingSessionsTable.scheduledAt,durationMinutes:trainingSessionsTable.durationMinutes,location:trainingSessionsTable.location}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,team.clubId),sessionTeamScope(team.id),eq(trainingSessionsTable.sessionKind,"regular"),gte(trainingSessionsTable.scheduledAt,new Date(fromDate.getTime()-86400000)),lte(trainingSessionsTable.scheduledAt,new Date(fromDate.getTime()+46*86400000))));
  await ensureTrainingCalendarOverridesTable();
  const from = trainingLocalDate(fromDate);
  const end = new Date(from + "T12:00:00Z");
  end.setUTCDate(end.getUTCDate() + 44);
  const to = trainingLocalDate(end);
  const overrides = trainingCalendarOverridesTable;
  const cancelledSessions = sessions.filter(session => ["cancelled", "canceled"].includes(session.status));
  const calendarTeamIds = [...new Set([team.id, ...(team.trainingSchedule ?? []).flatMap(slot => slot.jointTeamId ? [slot.jointTeamId] : []),
    ...cancelledSessions.flatMap(session => session.teamId ? [session.teamId] : [])])];
  const changes = await db.select().from(overrides).where(and(eq(overrides.clubId, team.clubId), or(inArray(overrides.teamId, calendarTeamIds), eq(overrides.targetTeamId, team.id)),
    or(and(gte(overrides.originalDate, from), lte(overrides.originalDate, to)),
      and(gte(overrides.newDate, from), lte(overrides.newDate, to)),
      and(gte(overrides.targetDate, from), lte(overrides.targetDate, to)))));
  const activeSessions = sessions.filter(session => !cancelledSessions.includes(session));
  const principles = new Map(activeSessions.flatMap(session => {
    const principle = parentTrainingType(session.objectives);
    return principle ? [[parentTrainingOccurrence(team.id, session.scheduledAt), principle] as const] : [];
  }));
  const calendar = new Map<string, Record<string, unknown>>(overlaySharedTrainingRows(rows, activeSessions, team.id, team.name).map(row => {
    const occurrence = row.source === "shared_training_session"
      ? parentTrainingOccurrence(team.id, new Date(String(row.scheduledAt)))
      : String(row.id);
    return [String(row.id), { ...row, trainingType: principles.get(occurrence) ?? null }];
  }));
  for (const change of changes.sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled"))) {
    const item = { teamId: change.teamId, date: change.originalDate, startTime: change.originalStartTime, endTime: change.originalEndTime };
    const relatesToOriginal = programParticipants([team], item.teamId, item.date, item.startTime).includes(team.id);
    const joinedDestination = change.status === "joined" && change.targetTeamId === team.id;
    const destinationDate = change.newDate ?? change.targetDate;
    const destinationTime = change.newStartTime ?? change.targetStartTime;
    const id = `${team.id}-${item.date}-${item.startTime}`;
    const shared = cancelledSessions.some(session => session.teamId === item.teamId && parentTrainingOccurrence(team.id, session.scheduledAt) === id);
    const relates = relatesToOriginal || shared;
    if (!relates && !joinedDestination) continue;
    const original = calendar.get(id);
    if (change.status === "note") {
      if (original && relates) calendar.set(id, { ...original, changeReason: change.notes, campo: change.location ?? original.campo });
      continue;
    }
    const cancelled = change.status === "cancelled";
    if (!cancelled && destinationDate && destinationTime && destinationDate >= from && destinationDate <= to) {
      const destinationId = `${team.id}-${destinationDate}-${destinationTime}`;
      const destination = calendar.get(destinationId);
      calendar.set(destinationId, {
        ...destination, id: destinationId, teamId: team.id, teamName: team.name,
        title: change.status === "joined" ? "Allenamento congiunto" : "Allenamento riprogrammato",
        status: "scheduled", date: destinationDate, startTime: destinationTime,
        endTime: change.newEndTime ?? change.targetEndTime, scheduledAt: `${destinationDate}T${destinationTime}:00`,
        changeReason: change.notes, campo: change.location ?? destination?.campo ?? null,
      });
      if (destinationId === id) continue;
    }
    if (!relates || item.date < from || item.date > to) continue;
    calendar.set(id, {
      id, source: "team_training_schedule", title: cancelled ? "Allenamento annullato" : "Allenamento spostato",
      status: cancelled ? "cancelled" : "relocated", changeReason: change.notes,
      changeDestination: !cancelled && destinationDate && destinationTime
        ? `Nuovo appuntamento · ${destinationDate.split("-").reverse().join("/")} alle ${destinationTime}` : null,
      teamId: team.id, teamName: team.name, date: item.date, startTime: item.startTime, endTime: item.endTime,
      scheduledAt: `${item.date}T${item.startTime}:00`,
    });
  }
  return [...calendar.values()].sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
}

router.get("/parent/training", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  const now = new Date();
  if (!parentPlayerId) {
    res.json([]);
    return;
  }
  const [player] = await db.select({ teamId: playersTable.teamId }).from(playersTable)
    .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, parentPlayerId)));
  if (!player?.teamId) {
    res.json([]);
    return;
  }
  const [team] = await db.select().from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, player.teamId)));
  if (!team) {
    res.json([]);
    return;
  }

  const trainingRows = await parentTrainingCalendarForTeam(team, now);
  await ensureParentTrainingAvailabilityTable();
  const availabilityRows = trainingRows.length > 0
    ? sqlRows<{
      occurrenceId: string;
      status: string;
      reason: string | null;
      notes: string | null;
      updatedAt: Date | string | null;
    }>(await db.execute(sql`
      SELECT occurrence_id AS "occurrenceId", status, reason, notes, updated_at AS "updatedAt"
      FROM parent_training_availabilities
      WHERE club_id = ${clubId}
        AND team_id = ${team.id}
        AND player_id = ${parentPlayerId}
    `))
    : [];
  const availabilityByOccurrence = new Map(availabilityRows.map((row) => [row.occurrenceId, row]));

  res.json(trainingRows.map((row) => {
    const scheduledAt = new Date(String(row.scheduledAt));
    const deadline = parentTrainingAvailabilityDeadline(scheduledAt);
    const availability = availabilityByOccurrence.get(String(row.id));
    return {
      ...row,
      parentPlayerId,
      parentAvailability: availability
        ? {
          status: availability.status,
          reason: availability.reason ?? null,
          reasonLabel: parentAvailabilityReasonLabel(availability.reason),
          notes: availability.notes ?? null,
          updatedAt: availability.updatedAt ?? null,
        }
        : null,
      parentAvailabilityDeadline: deadline.toISOString(),
      parentAvailabilityLocked: ["cancelled", "relocated"].includes(String(row.status)) || now > deadline,
    };
  }));
});

router.patch("/parent/training-availability/:sessionId/:playerId", requireParentSession, async (req, res): Promise<void> => {
  const occurrenceId = String(req.params.sessionId ?? "").trim();
  const playerId = parseInt(String(req.params.playerId));
  const { status } = req.body as { status: string };
  const reason = String(req.body?.reason ?? "").trim();
  const notes = String(req.body?.notes ?? "").trim();
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);

  if (!["available", "unavailable", "pending"].includes(status)) {
    res.status(400).json({ error: "Invalid status" }); return;
  }
  if (!parentPlayerId || parentPlayerId !== playerId) {
    res.status(403).json({ error: "Puoi modificare solo la disponibilita del figlio collegato" }); return;
  }
  if (status === "unavailable" && !PARENT_AVAILABILITY_REASONS.has(reason)) {
    res.status(400).json({ error: "Motivo indisponibilita richiesto" }); return;
  }
  if (status === "unavailable" && reason === "other" && notes.length === 0) {
    res.status(400).json({ error: "Inserisci la motivazione in Altro" }); return;
  }

  const [player] = await db.select({ teamId: playersTable.teamId }).from(playersTable)
    .where(and(eq(playersTable.id, playerId), eq(playersTable.clubId, clubId)));
  if (!player?.teamId) { res.status(403).json({ error: "Giocatore non collegato a una squadra" }); return; }

  const [team] = await db.select().from(teamsTable)
    .where(and(eq(teamsTable.id, player.teamId), eq(teamsTable.clubId, clubId)));
  if (!team) { res.status(403).json({ error: "Squadra non trovata" }); return; }

  const trainingRows = await parentTrainingCalendarForTeam(team, new Date());
  const occurrence = trainingRows.find((row) => String(row.id) === occurrenceId);
  if (!occurrence) {
    res.status(404).json({ error: "Allenamento non trovato nel calendario generale" }); return;
  }

  if (["cancelled", "relocated"].includes(String(occurrence.status))) {
    res.status(409).json({ error: "Allenamento annullato o spostato" }); return;
  }
  const scheduledAt = new Date(String(occurrence.scheduledAt));
  if (new Date() > parentTrainingAvailabilityDeadline(scheduledAt)) {
    res.status(409).json({ error: "La disponibilita puo essere modificata fino all'orario dell'allenamento" }); return;
  }

  await ensureParentTrainingAvailabilityTable();
  const availabilityReason = status === "unavailable" ? reason : null;
  const availabilityNotes = status === "unavailable" ? (notes || null) : null;
  const updatedAt = new Date();
  const rows = sqlRows<{
    id: number;
    occurrenceId: string;
    playerId: number;
    status: string;
    reason: string | null;
    notes: string | null;
    updatedAt: Date | string | null;
  }>(await db.execute(sql`
    INSERT INTO parent_training_availabilities (
      club_id, team_id, player_id, occurrence_id, scheduled_at, status, reason, notes, updated_at
    )
    VALUES (
      ${clubId}, ${team.id}, ${playerId}, ${occurrenceId}, ${scheduledAt}, ${status},
      ${availabilityReason}, ${availabilityNotes}, ${updatedAt}
    )
    ON CONFLICT (club_id, team_id, player_id, occurrence_id)
    DO UPDATE SET
      scheduled_at = EXCLUDED.scheduled_at,
      status = EXCLUDED.status,
      reason = EXCLUDED.reason,
      notes = EXCLUDED.notes,
      updated_at = EXCLUDED.updated_at
    RETURNING id, occurrence_id AS "occurrenceId", player_id AS "playerId", status, reason, notes, updated_at AS "updatedAt"
  `));
  const row = rows[0];
  res.json({ ...row, reasonLabel: parentAvailabilityReasonLabel(row?.reason) });
});

router.get("/parent/activity", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const playerId = getParentPlayerId(req);
  const empty: ParentActivity = { playerName: null, trainings: [], matches: [] };
  if (!playerId) { res.json(empty); return; }
  const [player] = await db.select({ firstName: playersTable.firstName, lastName: playersTable.lastName, teamId:playersTable.teamId }).from(playersTable)
    .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, playerId)));
  if (!player) { res.json(empty); return; }
  const now = new Date();
  await ensureParentTrainingAvailabilityTable();
  const [attendance, availabilities, playedMatches] = await Promise.all([
    db.select({ id: trainingAttendancesTable.id, status: trainingAttendancesTable.status, notes: trainingAttendancesTable.notes,
      teamId: trainingSessionsTable.teamId, scheduledAt: trainingSessionsTable.scheduledAt, sessionNotes:trainingSessionsTable.notes, durationMinutes:trainingSessionsTable.durationMinutes,
      objectives: trainingSessionsTable.objectives, teamName: teamsTable.name })
      .from(trainingAttendancesTable)
      .innerJoin(trainingSessionsTable, and(eq(trainingSessionsTable.id, trainingAttendancesTable.trainingSessionId), eq(trainingSessionsTable.clubId, clubId)))
      .leftJoin(teamsTable, and(eq(teamsTable.id, trainingSessionsTable.teamId), eq(teamsTable.clubId, clubId)))
      .where(and(eq(trainingAttendancesTable.clubId, clubId), eq(trainingAttendancesTable.playerId, playerId),
        lte(trainingSessionsTable.scheduledAt, now), sql`${trainingSessionsTable.status} <> 'cancelled'`, sql`${trainingSessionsTable.sessionKind} <> 'tipo'`))
      .orderBy(desc(trainingAttendancesTable.createdAt)),
    db.execute(sql`SELECT a.occurrence_id AS "occurrenceId", a.scheduled_at AS "scheduledAt", a.status, a.reason, t.name AS "teamName"
      FROM parent_training_availabilities a JOIN teams t ON t.id = a.team_id AND t.club_id = ${clubId}
      WHERE a.club_id = ${clubId} AND a.player_id = ${playerId} AND a.scheduled_at <= ${now.toISOString()}`),
    db.select({ id: matchesTable.id, date: matchesTable.date, opponent: matchesTable.opponent, plan: matchesTable.matchPlan, teamName:teamsTable.name,teamCategory:teamsTable.category,section:teamsTable.clubSection })
      .from(callUpsTable).innerJoin(matchesTable, and(eq(matchesTable.id, callUpsTable.matchId), eq(matchesTable.clubId, clubId))).leftJoin(teamsTable,and(eq(teamsTable.id,matchesTable.teamId),eq(teamsTable.clubId,clubId)))
      .where(and(eq(callUpsTable.playerId, playerId),
        sql`lower(${callUpsTable.status}) NOT IN ('available','unavailable','availability','absent','declined','not_called')`))
      .orderBy(desc(matchesTable.date)),
  ]);
  const history = new Map<string, ParentTrainingActivity>();
  for (const row of sqlRows<{ occurrenceId: string; scheduledAt: Date | string; status: string; reason: string | null; teamName: string }>(availabilities)) {
    history.set(row.occurrenceId, { id: row.occurrenceId, scheduledAt: new Date(row.scheduledAt).toISOString(), teamName: row.teamName,
      trainingType: null, attendance: null, conduct: null, availability: row.status, availabilityReason: parentAvailabilityReasonLabel(row.reason) });
  }
  const scheduleTeams=attendance.some(row=>sessionTeamIds(row.teamId,row.sessionNotes).length>1)?await db.select({id:teamsTable.id,trainingSchedule:teamsTable.trainingSchedule}).from(teamsTable).where(eq(teamsTable.clubId,clubId)):[];
  const seen = new Set<string>();
  for (const row of attendance) {
    const key = row.teamId ? parentTrainingOccurrence(row.teamId, row.scheduledAt) : `attendance-${row.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ids=sessionTeamIds(row.teamId,row.sessionNotes);
    const candidates=ids.length>1?[...history.entries()].filter(([id])=>{const owner=Number(id.split('-')[0]);return (ids.includes(owner)||owner===player.teamId)&&trainingReplyMatches(id,{...row,notes:row.sessionNotes},scheduleTeams.find(team=>team.id===owner)?.trainingSchedule??[]);}):[];
    const matched=candidates.length===1?candidates[0]:undefined;
    const availability = history.get(key)??matched?.[1];
    if(matched&&matched[0]!==key)history.delete(matched[0]);
    history.set(key, { id: key, scheduledAt: row.scheduledAt.toISOString(), teamName: availability?.teamName ?? row.teamName ?? "Squadra",
      trainingType: parentTrainingType(row.objectives), attendance: row.status, conduct: parseAttendanceConduct(row.notes),
      availability: availability?.availability ?? null, availabilityReason: availability?.availabilityReason ?? null });
  }
  const uniqueMatches = [...new Map(playedMatches.map(match => [match.id, match])).values()];
  const response: ParentActivity = {
    playerName: `${player.firstName} ${player.lastName}`,
    trainings: [...history.values()].sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt)),
    matches: uniqueMatches.map(match => ({ id: match.id, date: match.date.toISOString(), opponent: match.opponent,
      minutes: parentPlayedMinutes(match.plan, playerId), rotation:buildMatchRotationSummary(match.plan,[{id:playerId,firstName:player.firstName,lastName:player.lastName}],defaultRotationCapacity(match.teamName,match.teamCategory,match.section),false) })),
  };
  res.json(response);
});

router.get("/parent/attendance", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  if (!parentPlayerId) {
    res.json([]);
    return;
  }

  const rows = await db.select().from(trainingAttendancesTable)
    .where(and(eq(trainingAttendancesTable.clubId, clubId), eq(trainingAttendancesTable.playerId, parentPlayerId)))
    .orderBy(desc(trainingAttendancesTable.createdAt));

  const enriched = await Promise.all(rows.map(async (row) => {
    const [session] = await db.select().from(trainingSessionsTable)
      .where(and(eq(trainingSessionsTable.clubId, clubId), eq(trainingSessionsTable.id, row.trainingSessionId)));
    let teamName = null;
    if (session?.teamId) {
      const [team] = await db.select({ name: teamsTable.name }).from(teamsTable)
        .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, session.teamId)));
      teamName = team?.name ?? null;
    }
    if (!session || session.status === "cancelled" || session.sessionKind === "tipo") return null;
    // Legacy endpoint remains compatible, but never sends internal attendance
    // notes, technical session titles or session identifiers to parents.
    return { id: row.id, playerId: row.playerId, status: row.status, notes: null,
      sessionTitle: parentTrainingType(session.objectives) ?? "Allenamento", conduct: parseAttendanceConduct(row.notes),
      scheduledAt: session.scheduledAt, teamName };
  }));

  res.json(enriched.filter(Boolean));
});

router.get("/parent/matches", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  let parentTeamId: number | null = null;
  if (parentPlayerId) {
    const [player] = await db.select({ teamId: playersTable.teamId }).from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, parentPlayerId)));
    parentTeamId = player?.teamId ?? null;
    if (!parentTeamId) {
      res.json([]);
      return;
    }
  }

  const matchConditions = [eq(matchesTable.clubId, clubId)];
  if (parentPlayerId && parentTeamId) matchConditions.push(eq(matchesTable.teamId, parentTeamId));
  const matches = await db.select().from(matchesTable)
    .where(and(...matchConditions))
    .orderBy(asc(matchesTable.date)).limit(50);

  await ensureParentAvailabilityColumns();
  const enriched = await Promise.all(matches.map(async (match) => {
    let teamName = null;
    let preparationCapacity = 11;
    if (match.teamId) {
      const [team] = await db.select({ name: teamsTable.name, category: teamsTable.category, section: teamsTable.clubSection }).from(teamsTable).where(and(eq(teamsTable.id, match.teamId), eq(teamsTable.clubId, clubId)));
      teamName = team?.name ?? null;
      preparationCapacity = defaultRotationCapacity(team?.name, team?.category, team?.section);
    }
    const callUps = await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, match.id));
    const callUpsWithNames = await Promise.all(callUps.map(async (cu) => {
      const [player] = await db.select({ firstName: playersTable.firstName, lastName: playersTable.lastName })
        .from(playersTable).where(and(eq(playersTable.id, cu.playerId), eq(playersTable.clubId, clubId)));
      return { id:cu.id,matchId:cu.matchId,playerId:cu.playerId,status:cu.status,playerName: player ? `${player.firstName} ${player.lastName}` : `#${cu.playerId}` };
    }));
    const ownCallUpRows = parentPlayerId
      ? sqlRows<ParentAvailabilityMeta>(await db.execute(sql`
          SELECT status, parent_availability_status, parent_availability_reason, parent_availability_notes, parent_availability_updated_at
          FROM call_ups
          WHERE match_id = ${match.id} AND player_id = ${parentPlayerId}
          ORDER BY
            CASE WHEN lower(status) NOT IN ('available', 'unavailable', 'availability', 'absent', 'declined', 'not_called') THEN 0 ELSE 1 END,
            id DESC
          LIMIT 1
        `))
      : [];
    const ownCallUp = ownCallUpRows[0] ?? null;
    const kickoff = match.isPostponed && match.rescheduleDate ? match.rescheduleDate : match.date;
    const deadline = parentAvailabilityDeadline(kickoff);
    return {
      ...parentPublicMatch(match, preparationCapacity),
      teamName,
      callUps: [...new Map(callUpsWithNames.filter(cu=>isCoachCallupStatus(cu.status)).map(cu=>[cu.playerId,cu])).values()],
      parentPlayerId,
      parentAvailability: ownCallUp
        ? {
          status: ownCallUp.parent_availability_status ?? (["available", "unavailable"].includes(String(ownCallUp.status).toLowerCase()) ? ownCallUp.status : null),
          reason: ownCallUp.parent_availability_reason ?? null,
          reasonLabel: parentAvailabilityReasonLabel(ownCallUp.parent_availability_reason),
          notes: ownCallUp.parent_availability_notes ?? null,
          updatedAt: ownCallUp.parent_availability_updated_at ?? null,
        }
        : null,
      parentAvailabilityDeadline: deadline.toISOString(),
      parentAvailabilityLocked: new Date() > deadline,
      parentAvailabilityCanWithdraw: new Date() < kickoff,
      parentAvailabilityCanEdit: new Date() < kickoff,
    };
  }));

  res.json(enriched);
});

async function familyCalendarEvents(clubId: number, parentPlayerId: number | null, eventId?: number) {
  await ensureFamilyEventStorage();
  const [player] = parentPlayerId ? await db.select({ teamId: playersTable.teamId, section: playersTable.clubSection })
    .from(playersTable).where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, parentPlayerId))).limit(1) : [];
  if (parentPlayerId && !player) return [];

  const event = calendarExtraEventsTable;
  const rows = await db
    .select({ ...getTableColumns(event), clubWide: sql<boolean>`(${clubWideAppointment})` })
    .from(event)
    .where(and(
      eq(event.clubId, clubId),
      ne(event.targetAudience, "staff"),
      eventId === undefined ? undefined : eq(event.id, eventId),
      or(eq(event.targetAudience, "all"), eq(event.targetAudience, "parents"), eq(event.notifyParents, 1)),
    ))
    .orderBy(asc(event.dateFrom));

  return rows.filter(item => {
    if (item.clubWide) return true;
    if (item.playerIds?.length) return parentPlayerId != null && item.playerIds.map(Number).includes(parentPlayerId);
    if (item.teamIds?.length) return player?.teamId != null && item.teamIds.map(Number).includes(player.teamId);
    if (item.memberIds?.length || item.targetAudience === "teams") return false;
    return item.targetMode === "all" && item.section === player?.section;
  });
}

router.get("/parent/calendar-extra-events", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const playerId = getParentPlayerId(req);
  const events = await familyCalendarEvents(clubId, playerId);
  const replies = playerId ? sqlRows<{ eventId: number; attending: boolean; counts: Record<string, number> }>(await db.execute(sql`
    SELECT event_id AS "eventId", attending, counts FROM calendar_event_family_replies WHERE club_id=${clubId} AND player_id=${playerId}
  `)) : [];
  const byEvent = new Map(replies.map(reply => [reply.eventId, reply]));
  res.json(events.map(event => ({ ...event, familyReply: byEvent.get(event.id) ?? null })));
});

router.put("/parent/calendar-extra-events/:id/reply", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const playerId = getParentPlayerId(req);
  const id = Number(req.params.id);
  const { attending, counts: raw } = req.body ?? {};
  if (!playerId) { res.sendStatus(403); return; }
  if (!Number.isSafeInteger(id) || id < 1 || typeof attending !== "boolean") { res.sendStatus(400); return; }
  const [event] = await familyCalendarEvents(clubId, playerId, id);
  if (!event) { res.sendStatus(404); return; }
  if (!event.familyReplyDeadline || trainingLocalDate() > event.familyReplyDeadline) { res.status(409).json({ error: "Adesioni chiuse per questo evento." }); return; }
  const counts: Record<string, number> = !attending ? {} : event.category !== "cena" ? { athlete: 1 } : Object.fromEntries(eventPartyKeys.map(key => [key, raw?.[key] ?? 0]));
  const values = Object.values(counts);
  if (!values.every(value => Number.isSafeInteger(value) && value >= 0 && value <= 100) || (attending && !values.some(value => value > 0))) {
    res.status(400).json({ error: "Indica il numero dei partecipanti." }); return;
  }
  await db.execute(sql`INSERT INTO calendar_event_family_replies(club_id,event_id,player_id,attending,counts)
    VALUES (${clubId},${id},${playerId},${attending},${JSON.stringify(counts)}::jsonb)
    ON CONFLICT(event_id,player_id) DO UPDATE SET attending=excluded.attending, counts=excluded.counts, updated_at=now()`);
  res.json({ eventId:id, attending, counts });
});

router.get("/parent/callups", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  if (!parentPlayerId) {
    res.json([]);
    return;
  }

  const callUps = await db.select().from(callUpsTable)
    .where(eq(callUpsTable.playerId, parentPlayerId))
    .orderBy(desc(callUpsTable.createdAt), desc(callUpsTable.id));

  const latestByMatch = new Map<number, (typeof callUps)[number]>();
  for (const callUp of callUps) {
    if (isCoachCallupStatus(callUp.status) && !latestByMatch.has(callUp.matchId)) {
      latestByMatch.set(callUp.matchId, callUp);
    }
  }

  const enriched = await Promise.all([...latestByMatch.values()].map(async (callUp) => {
    const [match] = await db.select().from(matchesTable)
      .where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.id, callUp.matchId)));
    if (!match) return null;
    let teamName = null;
    if (match.teamId) {
      const [team] = await db.select({ name: teamsTable.name }).from(teamsTable)
        .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, match.teamId)));
      teamName = team?.name ?? null;
    }
    const plan = match.matchPlan;
    const rosterRows = await db.select({ playerId: playersTable.id, firstName: playersTable.firstName,
      lastName: playersTable.lastName, status: callUpsTable.status }).from(callUpsTable)
      .innerJoin(playersTable, and(eq(playersTable.id, callUpsTable.playerId), eq(playersTable.clubId, clubId)))
      .where(eq(callUpsTable.matchId, match.id));
    const calledPlayers = [...new Map(rosterRows.filter(row => isCoachCallupStatus(row.status))
      .map(row => [row.playerId, { firstName: row.firstName, lastName: row.lastName, isOwnChild: row.playerId === parentPlayerId }])).values()]
      .sort((a, b) => a.lastName.localeCompare(b.lastName, "it") || a.firstName.localeCompare(b.firstName, "it"));
    return { id: callUp.id, status: callUp.status, teamName, calledPlayers, match: {
      id: match.id, opponent: match.opponent, date: match.date, homeAway: match.homeAway,
      competition: match.competition, location: match.location, result: match.result,
      notes: parentPublicMatch(match).notes, preMatchNotes: match.preMatchNotes,
      isPostponed: match.isPostponed, rescheduleDate: match.rescheduleDate, rescheduleTbd: match.rescheduleTbd,
      convocationAt: typeof plan?.convocationAt === "string" ? plan.convocationAt : null,
      convocationPlace: typeof plan?.convocationPlace === "string" ? plan.convocationPlace : null,
    } };
  }));

  res.json(enriched.filter(Boolean));
});

router.patch("/parent/availability/:matchId/:playerId", requireParentSession, async (req, res): Promise<void> => {
  const matchId = parseInt(String(req.params.matchId));
  const playerId = parseInt(String(req.params.playerId));
  const { status } = req.body as { status: string };
  const reason = String(req.body?.reason ?? "").trim();
  const notes = String(req.body?.notes ?? "").trim();
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);

  if (!["available", "unavailable", "pending"].includes(status)) {
    res.status(400).json({ error: "Invalid status" }); return;
  }
  if (!parentPlayerId || parentPlayerId !== playerId) {
    res.status(403).json({ error: "Puoi modificare solo la disponibilita del figlio collegato" }); return;
  }
  if (status === "unavailable" && !PARENT_AVAILABILITY_REASONS.has(reason)) {
    res.status(400).json({ error: "Motivo indisponibilita richiesto" }); return;
  }
  if (status === "unavailable" && reason === "other" && notes.length === 0) {
    res.status(400).json({ error: "Inserisci la motivazione in Altro" }); return;
  }

  const [player] = await db.select().from(playersTable)
    .where(and(eq(playersTable.id, playerId), eq(playersTable.clubId, clubId)));
  if (!player) { res.status(403).json({ error: "Player not in your club" }); return; }

  const [match] = await db.select().from(matchesTable)
    .where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  if (!match) { res.status(403).json({ error: "Match not in your club" }); return; }
  if (player.teamId && match.teamId && player.teamId !== match.teamId) {
    res.status(403).json({ error: "Partita non collegata alla squadra del figlio" }); return;
  }
  await ensureParentTournamentAvailability();
  if (await tournamentMatchScope(pool, matchId)) { res.status(409).json({ error: "Comunica la disponibilità dalla scheda del torneo: vale per tutte le sue giornate" }); return; }
  const kickoff = match.isPostponed && match.rescheduleDate ? match.rescheduleDate : match.date;
  const deadline = parentAvailabilityDeadline(kickoff);
  const now = new Date();
  const lateChange = now > deadline && ["available", "unavailable"].includes(status) && now < kickoff;
  if (now > deadline && !lateChange) {
    res.status(409).json({ error: now >= kickoff ? "La partita è già iniziata: contatta lo staff per una rettifica." : "Scegli Disponibile oppure Non disponibile. Le modifiche dopo la scadenza vengono segnalate allo staff." }); return;
  }

  await ensureParentAvailabilityColumns();
  const availabilityReason = status === "unavailable" ? reason : null;
  const availabilityNotes = status === "unavailable" ? (notes || null) : null;
  const updatedAt = new Date();
  const saved = await db.transaction(async tx => {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`parent-match:${clubId}:${matchId}:${playerId}`}))`);
  const [existing] = await tx.select({...getTableColumns(callUpsTable),parentAvailabilityStatus:sql<string|null>`parent_availability_status`}).from(callUpsTable)
    .where(and(eq(callUpsTable.matchId, matchId), eq(callUpsTable.playerId, playerId))).orderBy(desc(callUpsTable.id));
  let record: unknown;
  if (existing) {
    const rows = sqlRows(await tx.execute(sql`
      UPDATE call_ups
      SET parent_availability_status = ${status},
          parent_availability_reason = ${availabilityReason},
          parent_availability_notes = ${availabilityNotes},
          parent_availability_updated_at = ${updatedAt}
      WHERE match_id = ${matchId} AND player_id = ${playerId}
      RETURNING id, match_id AS "matchId", player_id AS "playerId", status,
        parent_availability_status AS "parentAvailabilityStatus",
        parent_availability_reason AS "parentAvailabilityReason",
        parent_availability_notes AS "parentAvailabilityNotes",
        parent_availability_updated_at AS "parentAvailabilityUpdatedAt",
        created_at AS "createdAt"
    `));
    record = rows[0];
  } else {
    const rows = sqlRows(await tx.execute(sql`
      INSERT INTO call_ups (match_id, player_id, status, parent_availability_status, parent_availability_reason, parent_availability_notes, parent_availability_updated_at)
      VALUES (${matchId}, ${playerId}, 'availability', ${status}, ${availabilityReason}, ${availabilityNotes}, ${updatedAt})
      RETURNING id, match_id AS "matchId", player_id AS "playerId", status,
        parent_availability_status AS "parentAvailabilityStatus",
        parent_availability_reason AS "parentAvailabilityReason",
        parent_availability_notes AS "parentAvailabilityNotes",
        parent_availability_updated_at AS "parentAvailabilityUpdatedAt",
        created_at AS "createdAt"
    `));
    record = rows[0];
  }
  const previousStatus = existing?.parentAvailabilityStatus ?? existing?.status;
  if (lateChange && previousStatus !== status && match.teamId) {
    const staff = await tx.select({userId:teamStaffAssignmentsTable.userId}).from(teamStaffAssignmentsTable)
      .where(and(eq(teamStaffAssignmentsTable.clubId,clubId),eq(teamStaffAssignmentsTable.teamId,match.teamId)));
    const [team] = await tx.select({coachId:teamsTable.coachId}).from(teamsTable).where(and(eq(teamsTable.clubId,clubId),eq(teamsTable.id,match.teamId)));
    const recipients = [...new Set([...staff.map(row=>row.userId),team?.coachId].filter((id):id is number=>typeof id === "number"))];
    if (recipients.length) await tx.insert(clubNotificationsTable).values({clubId,title:status === "available" ? "Disponibilità confermata dopo la scadenza" : "Disponibilità ritirata dopo la scadenza",type:"warning",targetAudience:"staff",targetRoles:[],targetUserIds:recipients,
      message:`${player.firstName} ${player.lastName} ${status === "available" ? "è disponibile" : "non è più disponibile"} per ${match.opponent} del ${kickoff.toLocaleString("it-IT",{timeZone:"Europe/Rome"})}.${status === "unavailable" ? ` Motivo: ${parentAvailabilityReasonLabel(reason)}${notes ? ` · ${notes}` : ""}.` : ""} Verifica la convocazione.`});
  }
  return record;
  });
  res.json(saved);
});

router.get("/parent/payments", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);

  const payments = await db.select().from(playerPaymentsTable)
    .where(and(
      eq(playerPaymentsTable.clubId, clubId),
      ...(parentPlayerId ? [eq(playerPaymentsTable.playerId, parentPlayerId)] : []),
    ))
    .orderBy(desc(playerPaymentsTable.createdAt));

  const enriched = await Promise.all(payments.map(async (p) => {
    const [player] = await db.select({ firstName: playersTable.firstName, lastName: playersTable.lastName, teamId: playersTable.teamId })
      .from(playersTable).where(and(eq(playersTable.id, p.playerId), eq(playersTable.clubId, clubId)));
    let teamName = null;
    if (player?.teamId) {
      const [team] = await db.select({ name: teamsTable.name }).from(teamsTable).where(and(eq(teamsTable.id, player.teamId), eq(teamsTable.clubId, clubId)));
      teamName = team?.name ?? null;
    }
    return { ...p, playerName: player ? `${player.firstName} ${player.lastName}` : `#${p.playerId}`, teamName };
  }));

  res.json(enriched);
});

router.get("/parent/kit", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  if (!parentPlayerId) {
    res.json([]);
    return;
  }

  const rows = await db.select().from(equipmentAssignmentsTable)
    .where(and(eq(equipmentAssignmentsTable.clubId, clubId), eq(equipmentAssignmentsTable.playerId, parentPlayerId)));

  const [player] = await db.select({ firstName: playersTable.firstName, lastName: playersTable.lastName, teamId: playersTable.teamId })
    .from(playersTable).where(and(eq(playersTable.id, parentPlayerId), eq(playersTable.clubId, clubId)));
  let teamName = null;
  if (player?.teamId) {
    const [team] = await db.select({ name: teamsTable.name }).from(teamsTable)
      .where(and(eq(teamsTable.id, player.teamId), eq(teamsTable.clubId, clubId)));
    teamName = team?.name ?? null;
  }

  const kit = await parentKitRows(clubId, parentPlayerId, rows[0]?.trainingKit);
  res.json(rows.length === 0 ? [] : [{
    playerName: player ? `${player.firstName} ${player.lastName}` : `#${parentPlayerId}`,
    teamName,
    trainingKit: JSON.stringify(kit),
  }]);
});

router.get("/parent/player-card", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const parentPlayerId = getParentPlayerId(req);
  if (!parentPlayerId) {
    res.json(null);
    return;
  }

  const [player] = await db.select().from(playersTable)
    .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, parentPlayerId)));
  if (!player) {
    res.json(null);
    return;
  }

  const [team] = player.teamId
    ? await db.select({ name: teamsTable.name, category: teamsTable.category, ageGroup: teamsTable.ageGroup, clubSection: teamsTable.clubSection }).from(teamsTable)
        .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.id, player.teamId)))
    : [null];

  const now = new Date();
  const teamIds = [...new Set([player.teamId, supplementalTrainingTeam(player.notes)].filter((id): id is number => id != null))];
  const trainingSessions = teamIds.length
    ? (await db
        .select()
        .from(trainingSessionsTable)
        .where(and(eq(trainingSessionsTable.clubId, clubId), or(...teamIds.map(id => sessionTeamScope(id)))))
        .orderBy(desc(trainingSessionsTable.scheduledAt)))
        .filter((session) => new Date(session.scheduledAt).getTime() <= now.getTime() && session.status !== "cancelled" && session.sessionKind !== "tipo")
    : [];
  const trainingSessionIds = trainingSessions.map((session) => session.id);
  const trainingAttendanceRows = trainingSessionIds.length > 0
    ? await db
        .select()
        .from(trainingAttendancesTable)
        .where(and(
          eq(trainingAttendancesTable.clubId, clubId),
          eq(trainingAttendancesTable.playerId, player.id),
          inArray(trainingAttendancesTable.trainingSessionId, trainingSessionIds),
          staffAttendance,
        ))
    : [];
  const presentTraining = trainingAttendanceRows.filter((row) => row.status === "present").length;
  const absentTraining = trainingAttendanceRows.filter((row) => row.status === "absent").length;
  await ensureCallupRulesStorage();
  const reviews = trainingSessionIds.length ? sqlRows<{ sessionId: number; conduct: string }>(await db.execute(sql`
    SELECT session_id AS "sessionId", conduct FROM training_conduct_reviews WHERE club_id = ${clubId}
      AND player_id = ${player.id} AND session_id IN (${sql.join(trainingSessionIds.map(id => sql`${id}`), sql`,`)})
  `)) : [];
  const conductBySession = new Map(trainingAttendanceRows.map(row => [row.trainingSessionId, parseAttendanceConduct(row.notes)]));
  for (const review of reviews) conductBySession.set(review.sessionId, review.conduct as "ottima" | "buona" | "discreta" | "insufficiente");
  const conductCounts: Record<string, number> = {};
  for (const conduct of conductBySession.values()) if (conduct) conductCounts[conduct] = (conductCounts[conduct] ?? 0) + 1;
  const trainingTotal = trainingSessions.length;
  const trainingRecorded = trainingAttendanceRows.length;

  const matches = player.teamId
    ? (await db
        .select()
        .from(matchesTable)
        .where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.teamId, player.teamId)))
        .orderBy(desc(matchesTable.date)))
        .filter((match) => new Date(match.date).getTime() <= now.getTime())
    : [];
  const matchIds = matches.map((match) => match.id);
  const callups = matchIds.length > 0
    ? await db
        .select()
        .from(callUpsTable)
        .where(and(eq(callUpsTable.playerId, player.id), inArray(callUpsTable.matchId, matchIds)))
    : [];
  const calledMatchIds = new Set(callups.filter(callup => !["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(String(callup.status ?? "").toLowerCase())).map(callup => callup.matchId));
  const recordedMinutes = matches.filter(match => calledMatchIds.has(match.id))
    .map(match => parentPlayedMinutes(match.matchPlan, player.id)).filter((minutes): minutes is number => minutes !== null);
  const matchAppearances = recordedMinutes.filter(minutes => minutes > 0).length;
  const disciplineCards = matches.flatMap((match) =>
    normalizeDisciplineCards(match.matchPlan)
      .filter((card) => card.playerId === player.id)
      .map((card) => ({
        matchId: match.id,
        date: match.date,
        opponent: match.opponent,
        type: card.cardType,
        reason: card.reason,
        notes: card.notes ?? null,
      })),
  );

  const fitnessData = await db
    .select()
    .from(playerFitnessDataTable)
    .where(and(eq(playerFitnessDataTable.clubId, clubId), eq(playerFitnessDataTable.playerId, player.id)))
    .orderBy(desc(playerFitnessDataTable.date));

  const motorTests = await motorTestHistory(clubId, player.id, teamIds);

  res.json({
    id: player.id,
    firstName: player.firstName,
    lastName: player.lastName,
    dateOfBirth: player.dateOfBirth,
    nationality: player.nationality,
    position: player.position,
    jerseyNumber: player.jerseyNumber,
    height: player.height,
    weight: player.weight,
    available: player.available,
    status: player.status,
    unavailabilityReason: player.unavailabilityReason,
    registered: player.registered,
    medicalCertificateExpiry: player.medicalCertificateExpiry,
    shuttleService: player.shuttleService,
    imageUrl: readPlayerPhoto(player.notes),
    team,
    activitySummary: {
      conduct: {
        status: conductCounts.insufficiente > 0 ? "Da monitorare" : Object.values(conductCounts).some(count => count > 0) ? "Regolare" : "Non registrata",
        reason: null,
        training: conductCounts,
        notes: stripMetaFromNotes(player.notes),
      },
      trainingAttendance: {
        totalPastSessions: trainingTotal,
        recorded: trainingRecorded,
        present: presentTraining,
        absent: absentTraining,
        unrecorded: Math.max(trainingTotal - trainingRecorded, 0),
        percentage: trainingTotal > 0 ? Math.round((presentTraining / trainingTotal) * 100) : null,
      },
      matchAttendance: {
        totalPastMatches: matches.length,
        callups: calledMatchIds.size,
        recorded: recordedMinutes.length,
        unrecorded: calledMatchIds.size - recordedMinutes.length,
        appearances: matchAppearances,
        percentage: recordedMinutes.length > 0 ? Math.round((matchAppearances / recordedMinutes.length) * 100) : null,
      },
      motorTests,
      fitnessTests: fitnessData.slice(0, 5).map((entry) => ({
        id: entry.id,
        date: entry.date,
        endurance: entry.endurance ?? null,
        strength: entry.strength ?? null,
        speed: entry.speed ?? null,
        notes: entry.notes ?? null,
      })),
      discipline: {
        cards: disciplineCards,
        supportedReasons: ["proteste", "fallo_di_gioco", "altro"],
        source: "Scheda partita",
      },
    },
  });
});

router.get("/parent/documents", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const playerId = getParentPlayerId(req);
  const [child] = playerId ? await db.select({ id: playersTable.id, firstName: playersTable.firstName, lastName: playersTable.lastName, teamName: teamsTable.name })
    .from(playersTable)
    .leftJoin(teamsTable, and(eq(teamsTable.id, playersTable.teamId), eq(teamsTable.clubId, clubId)))
    .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, playerId))) : [];
  const docs = child ? await db.select().from(playerDocumentsTable)
    .where(and(eq(playerDocumentsTable.clubId, clubId), eq(playerDocumentsTable.playerId, child.id)))
    .orderBy(desc(playerDocumentsTable.createdAt)) : [];
  const enriched = docs.map(doc => ({ ...doc, playerName: child ? child.firstName + " " + child.lastName : "", teamName: child?.teamName ?? null }));
  if (req.query.view !== "upload") { res.json(enriched); return; }
  res.json({
    child: child ?? null,
    clubDocs: enriched.filter(doc => doc.type !== "parentSubmission"),
    uploads: enriched.filter(doc => doc.type === "parentSubmission"),
  });
});

router.post("/parent/documents", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const playerId = getParentPlayerId(req);
  if (!playerId || req.body?.playerId !== playerId) { res.status(403).json({ error: "Seleziona il profilo del figlio a cui appartiene il documento." }); return; }
  const [child] = await db.select({ id: playersTable.id }).from(playersTable)
    .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, playerId)));
  if (!child) { res.status(404).json({ error: "Giocatore non disponibile." }); return; }
  const file = parseDocumentUpload(req.body, 5 * 1024 * 1024);
  if (file.error) { res.status(file.status).json({ error: file.error }); return; }
  const [saved] = await db.insert(playerDocumentsTable).values({
    clubId, playerId, type: "parentSubmission",
    notes: typeof req.body.notes === "string" ? req.body.notes.trim().slice(0, 2000) || null : null,
    ...file.attachment,
  }).returning();
  res.status(201).json(saved);
});

router.get("/parent/communications", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const childId = getParentPlayerId(req);

  const [clubAnnouncements, globalAnnouncements, children] = await Promise.all([
    db.select().from(platformAnnouncementsTable).where(eq(platformAnnouncementsTable.targetClubId, clubId)).orderBy(desc(platformAnnouncementsTable.sentAt)).limit(20),
    db.select().from(platformAnnouncementsTable).where(eq(platformAnnouncementsTable.targetClubId, null as any)).orderBy(desc(platformAnnouncementsTable.sentAt)).limit(10),
    childId ? db.select({ teamId: playersTable.teamId }).from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, childId))).limit(1) : [],
  ]);

  await ensureCallupRulesStorage();
  const personal = childId ? await db.select().from(parentNotificationsTable).where(and(
    eq(parentNotificationsTable.clubId, clubId), eq(parentNotificationsTable.parentUserId, req.session.userId!),
    sql`EXISTS (SELECT 1 FROM scoped_parent_notifications WHERE notification_id = ${parentNotificationsTable.id} AND player_id = ${childId})`
  )).orderBy(desc(parentNotificationsTable.createdAt)).limit(30) : [];
  const combined = [...clubAnnouncements, ...globalAnnouncements].flatMap(item => {
    if (item.type !== "calendar" || item.source !== "secretary") return [item];
    const message = calendarParentMessage(item.message, children[0]?.teamId ?? null);
    return message === null ? [] : [{ ...item, message }];
  });
  const feed = [...combined, ...personal.map(item => ({ id: -item.id, title: item.title, message: item.message, type: item.type, sentAt: item.createdAt }))]
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime()).slice(0, 30);

  res.json(feed);
});

router.get("/parent/notifications", requireParentSession, async (req, res): Promise<void> => {
  await ensureCallupRulesStorage();
  const rows = await db
    .select()
    .from(parentNotificationsTable)
    .where(and(eq(parentNotificationsTable.parentUserId, req.session.userId!), eq(parentNotificationsTable.clubId, req.session.clubId!), childNotificationScope(getParentPlayerId(req))))
    .orderBy(desc(parentNotificationsTable.createdAt));
  res.json(rows);
});

router.patch("/parent/notifications/:id/read", requireParentSession, async (req, res): Promise<void> => {
  await ensureCallupRulesStorage();
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db
    .update(parentNotificationsTable)
    .set({ isRead: true })
    .where(and(eq(parentNotificationsTable.id, id), eq(parentNotificationsTable.parentUserId, req.session.userId!), eq(parentNotificationsTable.clubId, req.session.clubId!), childNotificationScope(getParentPlayerId(req))))
    .returning();
  if (!row) { res.status(404).json({ error: "Notification not found" }); return; }
  res.json(row);
});

router.patch("/parent/notifications/read-all", requireParentSession, async (_req, res): Promise<void> => {
  await ensureCallupRulesStorage();
  await db
    .update(parentNotificationsTable)
    .set({ isRead: true })
    .where(and(eq(parentNotificationsTable.parentUserId, _req.session.userId!), eq(parentNotificationsTable.clubId, _req.session.clubId!), childNotificationScope(getParentPlayerId(_req))));
  res.sendStatus(204);
});

router.get("/parent/team/:teamId", requireParentSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const teamId = parseInt(String(req.params.teamId));

  const [team] = await db.select().from(teamsTable)
    .where(and(eq(teamsTable.id, teamId), eq(teamsTable.clubId, clubId)));
  if (!team) { res.status(404).json({ error: "Team not found" }); return; }

  const players = await db.select().from(playersTable)
    .where(and(eq(playersTable.teamId, teamId), eq(playersTable.clubId, clubId)))
    .orderBy(asc(playersTable.lastName));

  const upcomingTraining = generateParentTrainingCalendar(team, new Date()).slice(0, 5);

  const upcomingMatches = await db.select().from(matchesTable)
    .where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.teamId, teamId), gte(matchesTable.date, new Date())))
    .orderBy(asc(matchesTable.date)).limit(5);

  res.json({ ...team, players, upcomingTraining, upcomingMatches });
});

router.get("/admin/parent-code", requireAdminSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const [club] = await db.select({ accessCode: clubsTable.accessCode, parentCode: clubsTable.parentCode, name: clubsTable.name })
    .from(clubsTable).where(eq(clubsTable.id, clubId));
  if (!club) { res.status(404).json({ error: "Club not found" }); return; }
  res.json(club);
});

router.post("/admin/parent-code/regenerate", requireAdminSession, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const newCode = Math.random().toString(36).slice(2, 6).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
  const [updated] = await db.update(clubsTable).set({ parentCode: newCode }).where(eq(clubsTable.id, clubId)).returning({ parentCode: clubsTable.parentCode });
  res.json(updated);
});

export default router;
