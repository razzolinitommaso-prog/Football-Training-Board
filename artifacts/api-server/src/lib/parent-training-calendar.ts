import { db, teamsTable, trainingSessionsTable, trainingCalendarOverridesTable } from "@workspace/db";
import { and, eq, gte, lte, or, inArray } from "drizzle-orm";
import { trainingLocalDate, trainingSlotOnDate, parentTrainingOccurrence, parentTrainingType, overlaySharedTrainingRows, trainingLocalSlot, sessionTeamIds } from "@workspace/api-zod";
import { ensureTrainingCalendarOverridesTable } from "./training-calendar-storage";
import { sessionTeamScope } from "./session-team-scope";
import { programParticipants } from "./joint-training-program";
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

export function generateParentTrainingCalendar(team: typeof teamsTable.$inferSelect, fromDate: Date, days = 45) {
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

export async function parentTrainingCalendarForTeam(team:typeof teamsTable.$inferSelect,fromDate:Date, days = 45, includeIndividualSessions = false) {
 const rows=generateParentTrainingCalendar(team,fromDate,days);
 const sessions=await db.select({teamId:trainingSessionsTable.teamId,notes:trainingSessionsTable.notes,status:trainingSessionsTable.status,objectives:trainingSessionsTable.objectives,scheduledAt:trainingSessionsTable.scheduledAt,durationMinutes:trainingSessionsTable.durationMinutes,location:trainingSessionsTable.location}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,team.clubId),sessionTeamScope(team.id),eq(trainingSessionsTable.sessionKind,"regular"),gte(trainingSessionsTable.scheduledAt,new Date(fromDate.getTime()-86400000)),lte(trainingSessionsTable.scheduledAt,new Date(fromDate.getTime()+(days+1)*86400000))));
  await ensureTrainingCalendarOverridesTable();
  const from = trainingLocalDate(fromDate);
  const end = new Date(from + "T12:00:00Z");
  end.setUTCDate(end.getUTCDate() + days - 1);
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
  if (includeIndividualSessions) for (const session of sessions) {
    const { date, start } = trainingLocalSlot(session.scheduledAt);
    if (date < from || date > to) continue;
    const id = `${team.id}-${date}-${start}`;
    const original = calendar.get(id);
    if (cancelledSessions.includes(session)) {
      if (original) calendar.set(id, { ...original, status: "cancelled" });
      continue;
    }
    if (original?.source === "shared_training_session") {
      calendar.set(id, { ...original, participantTeamIds: sessionTeamIds(session.teamId, session.notes) });
      continue;
    }
    const endTime = session.durationMinutes ? trainingLocalSlot(new Date(session.scheduledAt.getTime() + session.durationMinutes * 60000)).start : original?.endTime;
    calendar.set(id, { ...original, id, date, startTime: start, endTime, scheduledAt: session.scheduledAt.toISOString(), teamId: team.id, teamName: team.name, title: "Allenamento", campo: session.location ?? original?.campo, participantTeamIds: sessionTeamIds(session.teamId, session.notes) });
  }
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
