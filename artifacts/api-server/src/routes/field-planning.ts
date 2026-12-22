import { Router, type Request } from "express";
import { db, pool, teamsTable, playersTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { canManageFieldLayouts, FieldPlanningDateSchema, FieldSpacePlanSchema, misplacedTournamentPitches, tournamentPitchGrid, trainingLocalDate, trainingSlotOnDate, type FieldSpaceActivity, type FieldSpaceActivityInfo, type FieldSpacePlan } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { getAssignedTeamIds, isClubWideListRole, normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { parentTrainingCalendarForTeam } from "../lib/parent-training-calendar";
import { activeTrainingGroup } from "../lib/joint-training-program";
import { requireCurrentParentAccess } from "../lib/parent-delegate-access";

const router = Router();
let storage: Promise<unknown> | undefined;
function ensureStorage() {
  return storage ??= pool.query(`CREATE TABLE IF NOT EXISTS field_space_plans (
    id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    plan_date date NOT NULL, facility text NOT NULL, start_time text NOT NULL, end_time text NOT NULL,
    layout jsonb NOT NULL, assignments jsonb NOT NULL, revision integer NOT NULL DEFAULT 0,
    updated_by integer, updated_at timestamptz NOT NULL DEFAULT now(), archived boolean NOT NULL DEFAULT false
  )`).catch(error => { storage = undefined; throw error; });
}
const time = (date: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
const overlap = (a: string, b: string, c: string, d: string) => a < d && c < b;
const facilityKey = (name: string) => name.trim().toLocaleLowerCase().replace(/\s+/g, " ");
const planSelect = `SELECT id, revision, plan_date::text AS date, facility, start_time AS "startTime", end_time AS "endTime", layout, assignments FROM field_space_plans WHERE club_id=$1 AND plan_date=$2 AND NOT archived`;

async function activities(req: Request, date: string) {
  const clubId = req.session.clubId!;
  const teams = await db.select().from(teamsTable).where(eq(teamsTable.clubId, clubId));
  const role = normalizeSessionRole(req.session.role);
  const sections = await resolveAllowedClubSections(req, undefined);
  const assigned = isClubWideListRole(role) ? null : await getAssignedTeamIds(req.session.userId!, clubId);
  const visible = new Set(teams.filter(team => (!sections || sections.includes(team.clubSection)) && (!assigned || assigned.includes(team.id))).map(team => team.id));
  const result = new Map<string, FieldSpaceActivity>();
  // Use the effective calendar, including cancelled, moved and joint training overrides.
  const calendars = await Promise.all(teams.filter(team => visible.has(team.id) || activeTrainingGroup(teams, team, date).some(id => visible.has(id))).map(async team => ({ team, rows: await parentTrainingCalendarForTeam(team, new Date(date + "T12:00:00Z"), 1, true) })));
  for (const { team, rows } of calendars) {
    for (const row of rows) {
      if (["cancelled", "canceled", "relocated"].includes(String(row.status))) continue;
      const scheduled = new Date(String(row.scheduledAt));
      const day = row.date ?? (Number.isFinite(scheduled.getTime()) ? trainingLocalDate(scheduled) : "");
      if (day !== date) continue;
      const start = String(row.startTime ?? (Number.isFinite(scheduled.getTime()) ? time(scheduled) : ""));
      if (!/^\d{2}:\d{2}$/.test(start)) continue;
      const teamIds = [...new Set([...activeTrainingGroup(teams, team, date), ...(Array.isArray(row.participantTeamIds) ? row.participantTeamIds.filter((id): id is number => typeof id === "number") : [])])].sort((a,b) => a-b);
      const key = `training:${teamIds.join("-")}:${date}:${start}`;
      if (!result.has(key)) result.set(key, { key, title: `Allenamento · ${teams.filter(t => teamIds.includes(t.id)).map(t => t.name).join(" / ")}`, teamIds, section: team.clubSection, startTime: start, endTime: row.endTime ? String(row.endTime) : null, location: row.campo ? String(row.campo) : null, lockerRoom: row.lockerRoom ? String(row.lockerRoom) : null, kind: "training" });
    }
  }
  const { rows } = await pool.query(`SELECT id, team_id, opponent, location, COALESCE(reschedule_date,date) AS at FROM matches WHERE club_id=$1 AND home_away='home' AND NOT reschedule_tbd AND (NOT is_postponed OR reschedule_date IS NOT NULL) AND (COALESCE(reschedule_date,date) AT TIME ZONE 'Europe/Rome')::date=$2::date`, [clubId, date]);
  for (const match of rows) {
    const team = teams.find(t => t.id === match.team_id && visible.has(t.id));
    if (!team) continue;
    const key = `match:${match.id}`;
    result.set(key, { key, title: `${team.name} · ${match.opponent}`, teamIds: [team.id], section: team.clubSection, startTime: time(new Date(match.at)), endTime: null, location: match.location, kind: "match" });
  }
  return [...result.values()].filter(activity => activity.teamIds.some(id => visible.has(id))).sort((a,b) => a.startTime.localeCompare(b.startTime));
}

const staffRoles = ["director", "technical_director", "sporting_director", "presidente", "admin", "coach", "fitness_coach", "athletic_director", "team_manager", "secretary"];

// The activity endpoint exposes only the assigned space, not the planning or assignments of other teams.
router.get("/field-planning/activity", requireAuth, requireCurrentParentAccess, async (req, res) => {
  const clubId = req.session.clubId;
  const role = normalizeSessionRole(req.session.role);
  const day = FieldPlanningDateSchema.safeParse(req.query.date);
  const matchId = Number(req.query.matchId ?? 0);
  const teamId = Number(req.query.teamId ?? 0);
  const start = String(req.query.startTime ?? "");
  if (!clubId || (role !== "parent" && (!req.session.userId || !staffRoles.includes(role)))) { res.sendStatus(403); return; }
  if (!day.success || (matchId ? !Number.isSafeInteger(matchId) || matchId < 1 : !Number.isSafeInteger(teamId) || teamId < 1 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start))) { res.sendStatus(400); return; }
  const date = day.data;
  const teams = await db.select().from(teamsTable).where(eq(teamsTable.clubId, clubId));
  let visible: Set<number>;
  if (role === "parent") {
    const playerId = req.session.parentPlayerId;
    if (!playerId) { res.sendStatus(403); return; }
    const [player] = await db.select({ teamId: playersTable.teamId }).from(playersTable).where(and(eq(playersTable.clubId,clubId),eq(playersTable.id,playerId)));
    if (!player) { res.sendStatus(403); return; }
    visible = new Set(player.teamId ? [player.teamId] : []);
    if (matchId) {
      const {rows} = await pool.query("SELECT m.team_id FROM matches m JOIN call_ups c ON c.match_id=m.id WHERE m.club_id=$1 AND m.id=$2 AND c.player_id=$3",[clubId,matchId,playerId]);
      for (const row of rows) if (row.team_id) visible.add(row.team_id);
    }
  } else {
    const sections = await resolveAllowedClubSections(req, undefined);
    const assigned = isClubWideListRole(role) ? null : await getAssignedTeamIds(req.session.userId!,clubId);
    visible = new Set(teams.filter(team => (!sections || sections.includes(team.clubSection)) && (!assigned || assigned.includes(team.id))).map(team => team.id));
  }
  const info: FieldSpaceActivityInfo = { location: null, lockerRoom: null, plans: [] };
  let matchesAssignment: (key:string)=>boolean;
  if (matchId) {
    const {rows:[match]} = await pool.query("SELECT team_id,location FROM matches WHERE club_id=$1 AND id=$2 AND home_away='home' AND NOT reschedule_tbd AND (NOT is_postponed OR reschedule_date IS NOT NULL) AND (COALESCE(reschedule_date,date) AT TIME ZONE 'Europe/Rome')::date=$3::date",[clubId,matchId,date]);
    if (!match || !visible.has(match.team_id)) { res.json(info); return; }
    info.location = match.location;
    matchesAssignment = key => key === `match:${matchId}`;
  } else {
    const team = teams.find(t=>t.id===teamId);
    if (!team) { res.json(info); return; }
    const group = activeTrainingGroup(teams,team,date);
    if (!group.some(id=>visible.has(id))) { res.json(info); return; }
    const calendar = await parentTrainingCalendarForTeam(team,new Date(date+"T12:00:00Z"),1,true);
    let occurrence = calendar.find(row => row.date===date && row.startTime===start);
    if (!occurrence && group[0] !== teamId) {
      const leader = teams.find(t=>t.id===group[0]);
      if (leader) occurrence = (await parentTrainingCalendarForTeam(leader,new Date(date+"T12:00:00Z"),1,true)).find(row=>row.date===date&&row.startTime===start);
    }
    if (!occurrence || ["cancelled","canceled","relocated"].includes(String(occurrence.status))) { res.json(info); return; }
    const weekday = new Intl.DateTimeFormat("it-IT",{weekday:"long",timeZone:"Europe/Rome"}).format(new Date(date+"T12:00:00Z")).normalize("NFD").replace(/\p{M}/gu,"");
    const slot = team.trainingSchedule?.find(s=>trainingSlotOnDate(s,date)&&s.day.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"")===weekday&&s.startTime===start);
    info.location = occurrence?.campo ? String(occurrence.campo) : null;
    info.lockerRoom = slot?.lockerRoom || (occurrence?.lockerRoom ? String(occurrence.lockerRoom) : null);
    matchesAssignment = key => { const match = /^training:([\d-]+):(\d{4}-\d{2}-\d{2}):(\d{2}:\d{2})$/.exec(key); return !!match && match[2]===date && match[3]===start && match[1].split("-").map(Number).includes(teamId); };
  }
  await ensureStorage();
  const {rows} = await pool.query<FieldSpacePlan>(planSelect,[clubId,date]);
  for (const plan of rows) for (const assignment of plan.assignments) if (matchesAssignment(assignment.activityKey)) info.plans.push({facility:plan.facility,startTime:plan.startTime,endTime:plan.endTime,layout:plan.layout,fieldNumbers:assignment.fieldNumbers,lockerRoom:assignment.lockerRoom});
  info.plans.sort((a,b)=>a.startTime.localeCompare(b.startTime));
  res.json(info);
});

router.use("/field-planning", requireAuth, async (req, res, next) => {
  if (!req.session.clubId || !req.session.userId || !staffRoles.includes(normalizeSessionRole(req.session.role))) { res.sendStatus(403); return; }
  await ensureStorage();
  next();
});

router.get("/field-planning", async (req, res) => {
  const date = FieldPlanningDateSchema.safeParse(req.query.date);
  if (!date.success) { res.status(400).json({ error: "Data non valida" }); return; }
  const [events, { rows }] = await Promise.all([activities(req, date.data), pool.query<FieldSpacePlan>(planSelect, [req.session.clubId, date.data])]);
  const keys = new Set(events.map(a => a.key));
  const plans = rows.map(plan => ({ ...plan, assignments: plan.assignments.filter(a => keys.has(a.activityKey)) }));
  res.json({ activities: events, plans: canManageFieldLayouts(normalizeSessionRole(req.session.role)) ? rows : plans.filter(p => p.assignments.length) });
});

router.put("/field-planning", async (req, res) => {
  if (!canManageFieldLayouts(normalizeSessionRole(req.session.role))) { res.sendStatus(403); return; }
  const parsed = FieldSpacePlanSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Controlla impianto, orari e campi" }); return; }
  const plan = parsed.data;
  const pitches = tournamentPitchGrid(plan.layout).pitches;
  if (!pitches.length || misplacedTournamentPitches(plan.layout, pitches).size) { res.status(400).json({ error: "Controlla le dimensioni, i margini e le distanze della lavagna" }); return; }
  const events = await activities(req, plan.date);
  const occupied = new Set<number>();
  for (const assignment of plan.assignments) {
    const event = events.find(a => a.key === assignment.activityKey);
    if (!event || (!event.endTime && event.startTime < plan.startTime) || !overlap(plan.startTime, plan.endTime, event.startTime, event.endTime ?? plan.endTime) || assignment.fieldNumbers.some(n => n > pitches.length || occupied.has(n))) {
      res.status(400).json({ error: "Controlla le attività e assegna ogni campo a una sola attività nella fascia" }); return;
    }
    assignment.fieldNumbers.forEach(n => occupied.add(n));
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`field-space:${req.session.clubId}:${plan.date}`]);
    const { rows } = await client.query<FieldSpacePlan>(planSelect, [req.session.clubId, plan.date]);
    const previous = rows.find(p => p.id === plan.id);
    if (plan.id && (!previous || previous.revision !== plan.revision)) { await client.query("ROLLBACK"); res.status(409).json({ error: "Disposizione aggiornata. Ricarica la pagina." }); return; }
    const conflictingPlans = rows.filter(p => p.id !== plan.id && overlap(plan.startTime, plan.endTime, p.startTime, p.endTime) && (facilityKey(p.facility) === facilityKey(plan.facility) || p.assignments.some(a => plan.assignments.some(b => a.activityKey === b.activityKey))));
    if (conflictingPlans.length) {
      await client.query("ROLLBACK"); res.status(409).json({ error: "Esiste già una disposizione sovrapposta per questo impianto o attività", actions: conflictingPlans.map(p => ({label:"Apri disposizione sovrapposta",detail:`${p.facility} · ${p.startTime}–${p.endTime}`,href:`/disposizione-campi?date=${plan.date}#field-plan-${p.id}`})) }); return;
    }
    const values = [req.session.clubId, plan.date, plan.facility, plan.startTime, plan.endTime, JSON.stringify(plan.layout), JSON.stringify(plan.assignments), req.session.userId];
    if (plan.id) await client.query(`UPDATE field_space_plans SET facility=$3,start_time=$4,end_time=$5,layout=$6::jsonb,assignments=$7::jsonb,updated_by=$8,revision=revision+1,updated_at=now() WHERE club_id=$1 AND plan_date=$2 AND id=$9`, [...values, plan.id]);
    else await client.query(`INSERT INTO field_space_plans(club_id,plan_date,facility,start_time,end_time,layout,assignments,updated_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8)`, values);
    await client.query("COMMIT"); res.json({ ok: true });
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
});

router.delete("/field-planning/:id", async (req, res) => {
  if (!canManageFieldLayouts(normalizeSessionRole(req.session.role))) { res.sendStatus(403); return; }
  const id = Number(req.params.id), revision = Number(req.query.revision);
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(revision) || revision < 0) { res.sendStatus(400); return; }
  const result = await pool.query("UPDATE field_space_plans SET archived=true,revision=revision+1 WHERE club_id=$1 AND id=$2 AND revision=$3 AND NOT archived", [req.session.clubId, id, revision]);
  if (!result.rowCount) { res.sendStatus(409); return; }
  res.json({ ok: true });
});
export default router;
