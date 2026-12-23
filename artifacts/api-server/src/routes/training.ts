import { canReadUniversalGuide } from "../lib/training-guideline-access";
import { guidelineSchema, readGuideline, writeGuideline, GUIDELINE_MARKER, DIRECTIVE_TYPES, directivePeriodSchema, directiveDate } from "@workspace/api-zod";
import { canManageTrainingWorkGroups, isArchivedPlayer } from "@workspace/api-zod";
import { stationSources, TRAINING_METHOD_GUIDES } from "@workspace/api-zod";
import { programParticipants, PROGRAM_MARKER } from "../lib/joint-training-program";
import { trainingLocalDate, trainingProgramLeader, WITHDRAWN_PLAYER_STATUS } from "@workspace/api-zod";
import { assignedTrainingProgram } from "../lib/training-program-access";
import { ensureParentTrainingAvailabilityTable } from "../lib/training-availability";
import { ensureTrainingTrials, listTrainingTrials, trainingTrialsForSession, TRAINING_TRIAL_STATUS, validTrainingTrialDate } from "../lib/training-trials";
import { readSessionAttendance, readSessionEligibility } from "../lib/training-session-attendance";
import { excludeTrainingPlayers, restrictTrainingRotationPlayers, validateTrainingRotations, type TrainingRotations } from "@workspace/api-zod";
import { rosterMembers, playerBirthYear } from "../lib/training-roster-policy";
import { planningActivities, planningExercises, resolvedStationRotations, recalculateRotationPlan, planningVersion, rotationTimings } from "../lib/training-session-planning";
import { sessionTeamScope, sessionTeamIds, consolidateSharedDrafts } from "../lib/session-team-scope";
import { ensureTrainingSuppressions, sameTrainingMinute, trainingDeletionSummary } from "../lib/training-session-integrity";
import { readSessionPlan, ensureSessionPlans, resultRows, timingSignature } from "../lib/training-session-planning";
import { AUTO_TRAINING_MARKER } from "../lib/automatic-training-drafts";
import { Router, type IRouter } from "express";
import { db, trainingSessionsTable, trainingDirectivesTable, teamsTable, teamStaffAssignmentsTable, playersTable, usersTable, clubMembershipsTable, exercisesTable, trainingSessionExercisesTable } from "@workspace/db";
import { prepareReusedBoard } from "@workspace/api-zod";
import { eq, and, gte, desc, inArray, sql, or, isNull } from "drizzle-orm";
import {
  ListTrainingSessionsResponse,
  ListTrainingSessionsQueryParams,
  CreateTrainingSessionBody,
  GetTrainingSessionResponse,
  GetTrainingSessionParams,
  UpdateTrainingSessionParams,
  UpdateTrainingSessionBody,
  UpdateTrainingSessionResponse,
  DeleteTrainingSessionParams,
  GetDashboardStatsResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import trainingSupervision from "./training-supervision";
import { canViewAllClubTrainingSessions, isClubWideListRole, normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { requireClubAndUserIds } from "../lib/session-context";

/** Per le statistiche dashboard: solo chi è vincolato alle squadre assegnate (non il direttore tecnico). */
const DASHBOARD_ASSIGNMENT_SCOPED_NORM = new Set(["coach", "fitness_coach", "athletic_director"]);
const CAN_CREATE_ROLES = ["coach", "fitness_coach", "athletic_director", "technical_director"];
const STAFF_RESTRICTED_ROLES = ["coach", "fitness_coach", "athletic_director"];
const router: IRouter = Router();
// Dedicated endpoints enforce their own TD-only access; do not guard other training routes.
router.use((req, res, next) => {
  if (req.path === "/training-supervision" || /^\/training-sessions\/[^/]+\/review$/.test(req.path)) trainingSupervision(req, res, next);
  else next();
});

function staffRoleForSection(raw: string | null | undefined, section: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { bySection?: Record<string, string> };
    if (parsed?.bySection && typeof parsed.bySection === "object") {
      if (section && parsed.bySection[section]) return parsed.bySection[section];
      return Object.values(parsed.bySection)[0] ?? null;
    }
  } catch {
    return raw;
  }
  return raw;
}

async function getAssignedTeamIds(clubId: number, userId: number): Promise<number[]> {
  const assignedRows = await db
    .select({ teamId: teamStaffAssignmentsTable.teamId })
    .from(teamStaffAssignmentsTable)
    .where(and(eq(teamStaffAssignmentsTable.userId, userId), eq(teamStaffAssignmentsTable.clubId, clubId)));
  const coachedRows = await db
    .select({ id: teamsTable.id })
    .from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.coachId, userId)));
  return [...new Set([...assignedRows.map((r) => r.teamId), ...coachedRows.map((r) => r.id)])];
}

async function getPrimaryCoachTeamIds(clubId: number, userId: number): Promise<number[]> {
  const coachedRows = await db
    .select({ id: teamsTable.id })
    .from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.coachId, userId)));

  const [membership] = await db
    .select({ role: clubMembershipsTable.role, staffRole: clubMembershipsTable.staffRole })
    .from(clubMembershipsTable)
    .where(and(eq(clubMembershipsTable.clubId, clubId), eq(clubMembershipsTable.userId, userId)));

  if (membership?.role !== "coach") return coachedRows.map((team) => team.id);

  const assignedTeamIds = await getAssignedTeamIds(clubId, userId);
  if (assignedTeamIds.length === 0) return coachedRows.map((team) => team.id);

  const assignedTeams = await db
    .select({ id: teamsTable.id, clubSection: teamsTable.clubSection })
    .from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), inArray(teamsTable.id, assignedTeamIds)));

  const primaryByRole = assignedTeams
    .filter((team) => staffRoleForSection(membership.staffRole, team.clubSection) === "primo_allenatore")
    .map((team) => team.id);

  return [...new Set([...coachedRows.map((team) => team.id), ...primaryByRole])];
}

async function canAccessTeamForRestrictedRole(clubId: number, userId: number, teamId: number | null): Promise<boolean> {
  if (!teamId) return true;
  const assignedTeamIds = await getAssignedTeamIds(clubId, userId);
  return assignedTeamIds.includes(teamId);
}


async function canManageSession(
  session: typeof trainingSessionsTable.$inferSelect,
  clubId: number,
  userId: number,
  role: string,
): Promise<boolean> {
  if (role === "secretary") return false;
  if (role === "technical_director") return session.sessionKind === "tipo" && session.createdByUserId === userId;
  if (session.sessionKind === "tipo") return session.createdByUserId === userId;
  if (session.createdByUserId === userId) return true;
  if(STAFF_RESTRICTED_ROLES.includes(role)&&await assignedTrainingProgram(clubId,userId,session))return true;
  if (!STAFF_RESTRICTED_ROLES.includes(role) || !session.teamId) return false;
  if(session.notes?.startsWith(AUTO_TRAINING_MARKER)&&await canAccessTeamForRestrictedRole(clubId,userId,session.teamId))return true;
  const primaryCoachTeamIds = await getPrimaryCoachTeamIds(clubId, userId);
  return primaryCoachTeamIds.includes(session.teamId);
}

async function validSessionTeams(req: import("express").Request,teamId:number|null,notes:string|null|undefined,previous?:string|null) {
 const ids=sessionTeamIds(teamId,notes);if(ids.length<2)return true;
 const clubId=req.session.clubId!,role=normalizeSessionRole(req.session.role);
 const teams=await db.select().from(teamsTable).where(and(eq(teamsTable.clubId,clubId),inArray(teamsTable.id,ids)));
 const sections=await resolveAllowedClubSections(req,undefined);
 if(teams.length!==ids.length||teams.some(t=>sections&&!sections.includes(t.clubSection))||new Set(teams.map(t=>t.clubSection)).size!==1||new Set(teams.map(t=>t.seasonId)).size!==1)return false;
 if(previous&&JSON.stringify(sessionTeamIds(teamId,previous).sort())===JSON.stringify([...ids].sort()))return true;
 if(STAFF_RESTRICTED_ROLES.includes(role)){const assigned=await getAssignedTeamIds(clubId,req.session.userId!);if(ids.some(id=>!assigned.includes(id)))return false;}

 const exists=resultRows<{present:boolean}>(await db.execute(sql`SELECT to_regclass('training_roster_groups') IS NOT NULL AND to_regclass('training_roster_group_teams') IS NOT NULL AS present`))[0]?.present;
 if(!exists)return false;
 const groups=resultRows<{ids:number[]}>(await db.execute(sql`SELECT array_agg(l.team_id ORDER BY l.team_id) AS ids FROM training_roster_groups g JOIN training_roster_group_teams l ON l.group_id=g.id WHERE g.club_id=${clubId} AND g.kind='shared' AND NOT g.archived GROUP BY g.id`));
 return groups.some(g=>g.ids.length===ids.length&&g.ids.every(id=>ids.includes(id)));
}

async function enrichSession(
  session: typeof trainingSessionsTable.$inferSelect,
  viewer?: { clubId: number; userId: number; role: string },
  lookup?: {teams:Map<number,string>;creators:Map<number,string>;canEdit:(session:typeof trainingSessionsTable.$inferSelect)=>boolean},
) {
  let teamName: string | null = lookup?.teams.get(session.teamId??0)??null;
  if (!lookup && session.teamId) {
    const [team] = await db.select().from(teamsTable).where(and(eq(teamsTable.id, session.teamId), eq(teamsTable.clubId, session.clubId)));
    if (team) teamName = team.name;
  }
  let creatorName: string | null = lookup?.creators.get(session.createdByUserId??0)??null;
  if (!lookup && session.createdByUserId) {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, session.createdByUserId));
    if (user) creatorName = `${user.firstName} ${user.lastName}`;
  }
  const canEdit = lookup?lookup.canEdit(session):viewer ? await canManageSession(session, viewer.clubId, viewer.userId, viewer.role) : undefined;
  return {
    ...session,
    teamId: session.teamId ?? null,
    teamName,
    creatorName,
    description: session.description ?? null,
    durationMinutes: session.durationMinutes ?? null,
    location: session.location ?? null,
    objectives: session.objectives ?? null,
    notes: session.notes ?? null,
    sentToUserIds: (session.sentToUserIds as number[] | null) ?? null,
    tdComment: session.tdComment ?? null,
    tdGuidelines: session.tdGuidelines ?? null,
    canEdit,
  };
}

// GET all training sessions (role-filtered)
function preparationSummaries(rows: { sessionId: number; phase: string | null; title: string | null }[]) {
  const summaries = new Map<number, { exerciseCount: number; phases: string[]; complete: boolean }>();
  for (const row of rows) {
    const value = summaries.get(row.sessionId) ?? { exerciseCount: 0, phases: [], complete: false };
    value.exerciseCount++;
    const phase = String(row.phase ?? "").trim().toLowerCase();
    if (row.title?.trim() && ["iniziale", "centrale", "finale"].includes(phase) && !value.phases.includes(phase)) value.phases.push(phase);
    value.complete = ["iniziale", "centrale", "finale"].every(phase => value.phases.includes(phase));
    summaries.set(row.sessionId, value);
  }
  return summaries;
}

router.get("/training-sessions", requireAuth, async (req, res): Promise<void> => {
  const ids = requireClubAndUserIds(req);
  if (!ids) {
    res.status(400).json({ error: "Club context required" });
    return;
  }
  const { clubId, userId } = ids;
  const role = req.session.role ?? "";

  const requestedSection = req.query.section;
  if (requestedSection !== undefined && (typeof requestedSection !== "string" || !["scuola_calcio", "settore_giovanile", "prima_squadra"].includes(requestedSection))) {
    res.status(400).json({ error: "Settore non valido" });
    return;
  }
  // Explicit section narrows existing permissions; unscoped consumers keep their current behavior.
  const allowedSections = requestedSection ? await resolveAllowedClubSections(req, requestedSection) : undefined;
  const sectionTeams = allowedSections?.length
    ? await db.select({ id: teamsTable.id }).from(teamsTable)
        .where(and(eq(teamsTable.clubId, clubId), inArray(teamsTable.clubSection, allowedSections)))
    : [];
  const sectionScope = requestedSection
    ? sectionTeams.length ? inArray(trainingSessionsTable.teamId, sectionTeams.map(team => team.id)) : sql`false`
    : undefined;

  const guideScope = and(eq(trainingSessionsTable.sessionKind,"tipo"),isNull(trainingSessionsTable.teamId),sql`${trainingSessionsTable.notes} LIKE ${GUIDELINE_MARKER+"%"}`);
  const effectiveSectionScope = sectionScope ? or(sectionScope,guideScope) : undefined;
  const queryParams = ListTrainingSessionsQueryParams.safeParse(req.query);
  let sessions: (typeof trainingSessionsTable.$inferSelect)[] = [];
  let staffGuideSections: string[]=[];

  if (canViewAllClubTrainingSessions(role)) {
    let conditions: ReturnType<typeof eq>[] = [eq(trainingSessionsTable.clubId, clubId) as any];
    if (queryParams.success && queryParams.data.teamId) {
      conditions.push(sessionTeamScope(queryParams.data.teamId) as any);
    }
    if (effectiveSectionScope) conditions.push(effectiveSectionScope as any);
    if (!requestedSection && req.session.section && !isClubWideListRole(role)) {
      const sTeams = await db.select({ id: teamsTable.id }).from(teamsTable)
        .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, req.session.section)));
      const ids = sTeams.map(t => t.id);
      conditions.push(or(ids.length > 0 ? inArray(trainingSessionsTable.teamId, ids) : sql`false`,guideScope) as any);
    }
    sessions = await db
      .select()
      .from(trainingSessionsTable)
      .where(and(...conditions))
      .orderBy(desc(trainingSessionsTable.scheduledAt));
  } else {
    // coach, fitness_coach, athletic_director: sessions for assigned teams/annate
    // (plus own sessions and tipo sessions addressed to them)
    const assignedTeamIds = await getAssignedTeamIds(clubId, userId);
    const guideTeams=assignedTeamIds.length?await db.select({section:teamsTable.clubSection}).from(teamsTable).where(and(eq(teamsTable.clubId,clubId),inArray(teamsTable.id,assignedTeamIds))):[];
    const membershipSections=await resolveAllowedClubSections(req,undefined);
    staffGuideSections=[...new Set(guideTeams.map(team=>team.section).filter(section=>!membershipSections||membershipSections.includes(section)))];
    const teamScope =
      assignedTeamIds.length > 0
        ? or(or(...assignedTeamIds.map(sessionTeamScope)), sql`${trainingSessionsTable.teamId} is null`)
        : sql`${trainingSessionsTable.teamId} is null`;
    const primaryCoachTeamIds = await getPrimaryCoachTeamIds(clubId, userId);
    const collaboratorScope =
      primaryCoachTeamIds.length > 0
        ? inArray(trainingSessionsTable.teamId, primaryCoachTeamIds)
        : sql`false`;
    const assignedSessionsScope =
      assignedTeamIds.length > 0
        ? or(...assignedTeamIds.map(sessionTeamScope))
        : sql`false`;
    sessions = await db
      .select()
      .from(trainingSessionsTable)
      .where(
        and(
          eq(trainingSessionsTable.clubId, clubId),
          effectiveSectionScope,
          teamScope as any,
          or(
            assignedSessionsScope as any,
            eq(trainingSessionsTable.createdByUserId, userId),
            guideScope,
            collaboratorScope as any,
            and(
              eq(trainingSessionsTable.sessionKind, "tipo"),
              sql`${trainingSessionsTable.sentToUserIds}::jsonb @> ${JSON.stringify([userId])}::jsonb`
            )
          )
        )
      )
      .orderBy(desc(trainingSessionsTable.scheduledAt));
  }

  sessions=sessions.filter(session=>{const guide=readGuideline(session.notes);return !guide || (!requestedSection || guide.section===requestedSection) && (canViewAllClubTrainingSessions(role) || (guide.sourceGuideId ? session.createdByUserId===userId||session.sentToUserIds?.includes(userId) : staffGuideSections.includes(guide.section)));});
  sessions=sessions.filter(session=>![AUTO_TRAINING_MARKER+" GROUPED",AUTO_TRAINING_MARKER+" PROGRAM"].includes(session.notes??""));
  const [teamRows,creatorRows,primaryIds,assignedIds]=await Promise.all([
    db.select({id:teamsTable.id,name:teamsTable.name}).from(teamsTable).where(and(eq(teamsTable.clubId,clubId),inArray(teamsTable.id,[...new Set(sessions.flatMap(session=>session.teamId?[session.teamId]:[]))]))),
    db.select({id:usersTable.id,firstName:usersTable.firstName,lastName:usersTable.lastName}).from(usersTable).where(inArray(usersTable.id,[...new Set(sessions.flatMap(session=>session.createdByUserId?[session.createdByUserId]:[]))])),
    STAFF_RESTRICTED_ROLES.includes(role)?getPrimaryCoachTeamIds(clubId,userId):Promise.resolve([] as number[]),
    STAFF_RESTRICTED_ROLES.includes(role)?getAssignedTeamIds(clubId,userId):Promise.resolve([] as number[]),
  ]);
  const programEditable=new Set(sessions.filter(session=>session.notes?.includes("[FTB_PROGRAM_TEAMS]")&&sessionTeamIds(session.teamId,session.notes).some(id=>assignedIds.includes(id))).map(session=>session.id));
  const lookup = {
    teams: new Map(teamRows.map(team => [team.id, team.name])),
    creators: new Map(creatorRows.map(user => [user.id, `${user.firstName} ${user.lastName}`])),
    canEdit: (session: typeof trainingSessionsTable.$inferSelect) => {
      if (role === "secretary") return false;
      if (role === "technical_director") return session.sessionKind === "tipo" && session.createdByUserId === userId;
      if (session.sessionKind === "tipo") return session.createdByUserId === userId;
      return session.createdByUserId === userId || STAFF_RESTRICTED_ROLES.includes(role) &&
        (programEditable.has(session.id) || !!session.teamId && (primaryIds.includes(session.teamId) || !!session.notes?.startsWith(AUTO_TRAINING_MARKER) && assignedIds.includes(session.teamId)));
    },
  };
  const enriched = await Promise.all(sessions.map((session) => enrichSession(session, { clubId, userId, role },lookup)));
  if (req.query.includePreparation === "1" && sessions.length > 0) {
    const result = await db.execute(sql`
      SELECT link.training_session_id AS "sessionId", exercise.training_phase AS phase, exercise.title
      FROM training_session_exercises link
      LEFT JOIN exercises exercise ON exercise.id = link.exercise_id AND exercise.club_id = ${clubId}
      WHERE link.training_session_id IN (${sql.join(sessions.map(session => sql`${session.id}`), sql`, `)})
    `);
    const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { sessionId: number; phase: string | null; title: string | null }[];
    const summaries = preparationSummaries(rows);
    res.json(enriched.map(session => ({ ...session, preparation: summaries.get(session.id) ?? { exerciseCount: 0, phases: [], complete: false } })));
    return;
  }
  res.json(enriched);
});

// POST new training session
router.post("/training-sessions", requireAuth, async (req, res): Promise<void> => {
  const role = req.session.role ?? "";
  const userId = req.session.userId!;

  if (!CAN_CREATE_ROLES.includes(role)) {
    res.status(403).json({ error: "Non hai i permessi per creare sedute di allenamento" });
    return;
  }

  const isTemplate = role === "technical_director" || req.body.sessionKind === "tipo";
  const rawGuide = req.body.guideline;
  if (rawGuide !== undefined) {
    const guide = guidelineSchema.safeParse(rawGuide);
    if (!guide.success || !isTemplate) { res.status(400).json({error: "Completa principio e obiettivo della linea guida del settore"}); return; }
    const sections = await resolveAllowedClubSections(req, guide.data.section);
    if (!sections?.includes(guide.data.section)) { res.sendStatus(403); return; }
    if (role !== "technical_director") {
      if (!STAFF_RESTRICTED_ROLES.includes(role) || !guide.data.sourceGuideId) { res.sendStatus(403); return; }
      const [source] = await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,req.session.clubId!),eq(trainingSessionsTable.id,guide.data.sourceGuideId)));
      const sourceGuide=readGuideline(source?.notes);
      if (!source || source.sessionKind!=="tipo" || !(await canReadUniversalGuide(req,source)) || sourceGuide?.sourceGuideId || sourceGuide?.section!==guide.data.section || sourceGuide.principle!==guide.data.principle) { res.status(403).json({error:"Linea guida di riferimento non accessibile"}); return; }
    } else if (guide.data.sourceGuideId) { res.status(400).json({error:"Il DT crea linee guida originali"}); return; }
    // The timestamp is retained only as storage compatibility, never a guide calendar slot.
    req.body.scheduledAt = new Date().toISOString();
    req.body.status = "scheduled";
    req.body.teamId = null;
    req.body.location = null;
    req.body.objectives = guide.data.principle;
    req.body.description = guide.data.objective;
    req.body.notes = writeGuideline(guide.data);
    const members = await db.select({ id: clubMembershipsTable.userId, role: clubMembershipsTable.role }).from(clubMembershipsTable).where(eq(clubMembershipsTable.clubId, req.session.clubId!));
    const assigned = await db.select({ id: teamStaffAssignmentsTable.userId }).from(teamStaffAssignmentsTable).innerJoin(teamsTable,eq(teamsTable.id,teamStaffAssignmentsTable.teamId)).where(and(eq(teamStaffAssignmentsTable.clubId,req.session.clubId!),eq(teamsTable.clubSection,guide.data.section)));
    const coaches = await db.select({ id: teamsTable.coachId }).from(teamsTable).where(and(eq(teamsTable.clubId,req.session.clubId!),eq(teamsTable.clubSection,guide.data.section)));
    const allowed = new Set([...assigned.map(row=>row.id),...coaches.map(row=>row.id)]);
    req.body.sentToUserIds = [...new Set(members.filter(member => role === "technical_director" ? STAFF_RESTRICTED_ROLES.includes(member.role)&&allowed.has(member.id) : member.role==="technical_director").map(member=>member.id))];
  } else if (isTemplate && typeof req.body.notes === "string" && req.body.notes.includes(GUIDELINE_MARKER)) { res.status(400).json({error:"Invia i dati strutturati della linea guida"}); return; }
  const parsed = CreateTrainingSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if(parsed.data.durationMinutes!=null&&(!Number.isInteger(parsed.data.durationMinutes)||parsed.data.durationMinutes<15||parsed.data.durationMinutes>300)){res.status(400).json({error:"La durata della seduta deve essere un numero intero tra 15 e 300 minuti"});return;}
  const body = req.body as {
    sessionKind?: string;
    sentToUserIds?: number[];
    teamId?: number | null;
    [key: string]: unknown;
  };
  if (role === "technical_director") body.sessionKind = "tipo";
  else if (body.sessionKind && body.sessionKind !== "regular" && !(body.sessionKind === "tipo" && rawGuide !== undefined)) { res.status(400).json({ error: "Lo staff prepara sedute operative; le linee guida sono proposte dal direttore tecnico" }); return; }

  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const hasTeamAccess = await canAccessTeamForRestrictedRole(req.session.clubId!, userId, body.teamId ?? null);
    if (!hasTeamAccess) {
      res.status(403).json({ error: "Puoi creare sedute solo sulle annate assegnate" });
      return;
    }
  }

  if(body.teamId&&body.sessionKind!=="tipo"){
    const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.clubId,req.session.clubId!),eq(teamsTable.id,body.teamId)));
    if(trainingProgramLeader(team?.trainingSchedule,trainingLocalDate(parsed.data.scheduledAt))){res.status(409).json({error:"La squadra segue un programma congiunto: apri la seduta della squadra di riferimento dal calendario."});return;}
  }
  if(!await validSessionTeams(req,body.teamId??null,parsed.data.notes)){res.status(403).json({error:"Unione di annate non autorizzata o non configurata"});return;}
  const guide = TRAINING_METHOD_GUIDES.find(item => item.id === body.methodGuideId);
  if (body.methodGuideId !== undefined && rawGuide === undefined) {
    if (role !== "technical_director") { res.sendStatus(403); return; }
    const [team] = await db.select({ section: teamsTable.clubSection }).from(teamsTable).where(and(
      eq(teamsTable.id, body.teamId ?? 0), eq(teamsTable.clubId, req.session.clubId!),
    ));
    const recipients = Array.isArray(body.sentToUserIds) ? [...new Set(body.sentToUserIds)] : [];
    if (!guide || team?.section !== guide.section || !recipients.length || recipients.some(id => !Number.isSafeInteger(id) || id <= 0)) {
      res.status(400).json({ error: "Modello, annata o destinatari non validi." });
      return;
    }
    const eligible = await db.select({ id: clubMembershipsTable.userId }).from(clubMembershipsTable)
      .innerJoin(teamStaffAssignmentsTable, and(eq(teamStaffAssignmentsTable.clubId, clubMembershipsTable.clubId),
        eq(teamStaffAssignmentsTable.userId, clubMembershipsTable.userId), eq(teamStaffAssignmentsTable.teamId, body.teamId!)))
      .where(and(eq(clubMembershipsTable.clubId, req.session.clubId!), inArray(clubMembershipsTable.userId, recipients),
        inArray(clubMembershipsTable.role, STAFF_RESTRICTED_ROLES)));
    if (new Set(eligible.map(member => member.id)).size !== recipients.length) {
      res.status(403).json({ error: "Scegli i tecnici assegnati all’annata." });
      return;
    }
  }
  if (rawGuide !== undefined && body.methodGuideId !== undefined && (!guide || guide.section !== rawGuide.section)) { res.status(400).json({error:"Modello non compatibile con il settore"}); return; }
  const [session] = await db.transaction(async tx=>{
    const values={...parsed.data,clubId:req.session.clubId!,createdByUserId:userId,sessionKind:body.sessionKind??"regular",sentToUserIds:body.sentToUserIds??null};
    if(values.sessionKind==="regular"&&!await consolidateSharedDrafts(tx,req.session.clubId!,null,sessionTeamIds(body.teamId,values.notes),parsed.data.scheduledAt,parsed.data.durationMinutes??90))return [];
    if(body.teamId&&values.sessionKind==="regular"){
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`training-team|${req.session.clubId}|${body.teamId}`}))`);
      const slotRows=await tx.select({id:trainingSessionsTable.id}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,req.session.clubId!),eq(trainingSessionsTable.teamId,body.teamId),sameTrainingMinute(trainingSessionsTable.scheduledAt,parsed.data.scheduledAt),sql`${trainingSessionsTable.status} NOT IN ('cancelled','canceled')`,eq(trainingSessionsTable.sessionKind,"regular")));
      if(slotRows.length>1)return [];
      const [draft]=await tx.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,req.session.clubId!),eq(trainingSessionsTable.teamId,body.teamId),sameTrainingMinute(trainingSessionsTable.scheduledAt,parsed.data.scheduledAt),eq(trainingSessionsTable.notes,AUTO_TRAINING_MARKER),eq(trainingSessionsTable.title,"Allenamento da preparare"),eq(trainingSessionsTable.status,"scheduled"),sql`${trainingSessionsTable.objectives} IS NULL`,sql`NOT EXISTS(SELECT 1 FROM training_session_exercises e WHERE e.training_session_id=${trainingSessionsTable.id})`,sql`NOT EXISTS(SELECT 1 FROM training_attendances a WHERE a.training_session_id=${trainingSessionsTable.id})`)).limit(1);
      if(draft)return tx.update(trainingSessionsTable).set({...values,notes:parsed.data.notes??draft.notes}).where(eq(trainingSessionsTable.id,draft.id)).returning();
      const [occupied]=await tx.select({id:trainingSessionsTable.id}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,req.session.clubId!),eq(trainingSessionsTable.teamId,body.teamId),sameTrainingMinute(trainingSessionsTable.scheduledAt,parsed.data.scheduledAt),sql`${trainingSessionsTable.status} NOT IN ('cancelled','canceled')`,eq(trainingSessionsTable.sessionKind,"regular"))).limit(1);
      if(occupied)return [];
    }
    const [created] = await tx.insert(trainingSessionsTable).values(values).returning();
    if (guide) {
      const templateDuration = guide.stations.reduce((sum, station) => sum + station.durationMinutes, 0);
      const duration = values.durationMinutes ?? templateDuration;
      let elapsed = 0;
      const stations = await tx.insert(exercisesTable).values(guide.stations.map(station => {
        const start = Math.round(elapsed * duration / templateDuration);
        elapsed += station.durationMinutes;
        return {
          clubId: values.clubId, teamId: created.teamId, createdByUserId: userId, title: station.title,
          description: station.description, trainingPhase: station.phase,
          durationMinutes: Math.round(elapsed * duration / templateDuration) - start,
        };
      })).returning({ id: exercisesTable.id });
      await tx.insert(trainingSessionExercisesTable).values(stations.map(({ id }, order) => ({ trainingSessionId: created.id, exerciseId: id, order })));
    }
    return [created];
  });

  if(!session){res.status(409).json({error:"Esiste già una seduta per questa squadra, data e orario. Aprila per modificarla."});return;}
  const enriched = await enrichSession(session, { clubId: req.session.clubId!, userId, role });
  res.status(201).json(enriched);
});

// Adoption appends independent station copies; it never replaces existing preparation.
router.post("/training-sessions/:id/adopt", requireAuth, async (req, res): Promise<void> => {
  const role = normalizeSessionRole(req.session.role), clubId = req.session.clubId!, userId = req.session.userId!;
  const sourceId = Number(req.params.id), targetId = Number(req.body.targetSessionId);
  if (!STAFF_RESTRICTED_ROLES.includes(role)) { res.status(403).json({ error: "Solo lo staff della seduta può adottare una proposta" }); return; }
  if (![sourceId, targetId].every(id => Number.isSafeInteger(id) && id > 0) || sourceId === targetId) { res.status(400).json({ error: "Seduta non valida" }); return; }
  const [source] = await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id, sourceId), eq(trainingSessionsTable.clubId, clubId)));
  const target = await planningAccess(req, targetId, true);
  if (!source || source.sessionKind !== "tipo" || !(source.sentToUserIds?.includes(userId) || source.createdByUserId === userId || await canReadUniversalGuide(req,source)) || !target || target.sessionKind !== "regular" || !target.teamId || ["cancelled", "canceled"].includes(target.status)) { res.status(403).json({ error: "Proposta o seduta non accessibile" }); return; }
  const sourceGuide=readGuideline(source.notes);
  if(sourceGuide){const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.clubId,clubId),eq(teamsTable.id,target.teamId!)));if(team?.clubSection!==sourceGuide.section){res.status(403).json({error:"La linea guida appartiene a un altro settore"});return;}}
  if (source.teamId && !sessionTeamIds(target.teamId, target.notes).includes(source.teamId)) { res.status(403).json({ error: "La proposta appartiene a un’altra annata" }); return; }
  const links = await db.select().from(trainingSessionExercisesTable).where(eq(trainingSessionExercisesTable.trainingSessionId, sourceId));
  const requested = req.body.exerciseIds;
  if (requested !== undefined && (!Array.isArray(requested) || !requested.length || requested.some(id => !Number.isSafeInteger(id) || !links.some(link => link.exerciseId === id)))) { res.status(400).json({ error: "Selezione stazioni non valida" }); return; }
  const selected = links.filter(link => requested === undefined || requested.includes(link.exerciseId)).sort((a,b) => a.order - b.order);
  if (!selected.length) { res.status(400).json({ error: "La proposta non contiene stazioni" }); return; }
  const sources = await db.select().from(exercisesTable).where(and(eq(exercisesTable.clubId, clubId), inArray(exercisesTable.id, selected.map(link => link.exerciseId))));
  if (sources.length !== new Set(selected.map(link => link.exerciseId)).size) { res.status(400).json({ error: "Una stazione della proposta non è disponibile" }); return; }
  const existing = await db.select().from(trainingSessionExercisesTable).where(eq(trainingSessionExercisesTable.trainingSessionId, targetId));
  if (!Array.isArray(req.body.expectedExerciseIds) || JSON.stringify([...req.body.expectedExerciseIds].sort((a,b)=>a-b)) !== JSON.stringify(existing.map(link=>link.id).sort((a,b)=>a-b))) { res.status(409).json({ error: "La preparazione è cambiata: rileggi la seduta prima di confermare" }); return; }
  const result = await db.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM training_sessions WHERE id=${targetId} AND club_id=${clubId} FOR UPDATE`);
    const [freshTarget] = await tx.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,targetId),eq(trainingSessionsTable.clubId,clubId)));
    if (!freshTarget || freshTarget.teamId !== target.teamId || freshTarget.sessionKind !== "regular" || freshTarget.scheduledAt.getTime() !== target.scheduledAt.getTime() || freshTarget.notes !== target.notes || freshTarget.status !== target.status) return null;
    const current = await tx.select().from(trainingSessionExercisesTable).where(eq(trainingSessionExercisesTable.trainingSessionId, targetId));
    if (JSON.stringify(current.map(link=>link.id).sort((a,b)=>a-b)) !== JSON.stringify(existing.map(link=>link.id).sort((a,b)=>a-b))) return null;
    const oldExercises = current.length ? await tx.select().from(exercisesTable).where(inArray(exercisesTable.id, current.map(link=>link.exerciseId))) : [];
    if (sources.some(source => oldExercises.some(old => old.sourceExerciseId === source.id))) return null;
    let order = current.reduce((max, link)=>Math.max(max,link.order),-1) + 1;
    const createdIds: number[] = [];
    for (const link of selected) {
      const original = sources.find(ex=>ex.id===link.exerciseId)!;
      const { id, createdAt, updatedAt, ...values } = original;
      const [copy] = await tx.insert(exercisesTable).values({ ...values, clubId, teamId: target.teamId, createdByUserId: userId, sourceExerciseId: id,
        trainingDay: trainingLocalDate(target.scheduledAt), selectedPlayerIdsJson: null, scegliGiocatori: false, caricaRosaIntera: false,
        statoLavagnaJson: prepareReusedBoard(original.statoLavagnaJson, target.teamId) || null,
        drawingElementsJson: prepareReusedBoard(original.drawingElementsJson, target.teamId) || null,
        drawingData: original.statoLavagnaJson || original.drawingElementsJson ? null : original.drawingData,
        immagineAnteprima: null,
      }).returning();
      await tx.insert(trainingSessionExercisesTable).values({ trainingSessionId: targetId, exerciseId: copy.id, order: order++, notes: null });
      createdIds.push(copy.id);
    }
    return createdIds;
  });
  if (!result) { res.status(409).json({ error: "Preparazione cambiata o proposta già adottata: rileggi la seduta" }); return; }
  res.status(201).json({ targetSessionId: targetId, exerciseIds: result });
});

// GET single training session
router.get("/training-sessions/:id", requireAuth, async (req, res): Promise<void> => {
  const role = req.session.role ?? "";
  const params = GetTrainingSessionParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: params.error.message }); return; }

  const [session] = await db
    .select()
    .from(trainingSessionsTable)
    .where(and(eq(trainingSessionsTable.id, params.data.id), eq(trainingSessionsTable.clubId, req.session.clubId!)));

  if (!session) { res.status(404).json({ error: "Training session not found" }); return; }

  if (!canViewAllClubTrainingSessions(role)) {
    const hasTeamAccess = await canAccessTeamForRestrictedRole(req.session.clubId!, req.session.userId!, session.teamId ?? null) || STAFF_RESTRICTED_ROLES.includes(role)&&await assignedTrainingProgram(req.session.clubId!,req.session.userId!,session);
    const sentToCurrentUser = Array.isArray(session.sentToUserIds) && session.sentToUserIds.includes(req.session.userId!);
    const canSeeSession =
      hasTeamAccess &&
      (session.createdByUserId === req.session.userId! ||
        await canManageSession(session, req.session.clubId!, req.session.userId!, role) ||
        (session.sessionKind === "tipo" && sentToCurrentUser) || await canReadUniversalGuide(req,session));
    if (!canSeeSession) {
      res.status(403).json({ error: "La seduta non è assegnata al tuo profilo" });
      return;
    }
  }

  const enriched = await enrichSession(session, { clubId: req.session.clubId!, userId: req.session.userId!, role });
  res.json(enriched);
});

// PATCH training session
router.patch("/training-sessions/:id", requireAuth, async (req, res): Promise<void> => {
  const role = req.session.role ?? "";
  const userId = req.session.userId!;
  const clubId = req.session.clubId!;

  if (role === "admin" || role === "presidente" || role === "director" || role === "secretary") {
    res.status(403).json({ error: "Non hai i permessi per modificare sedute" });
    return;
  }

  const params = UpdateTrainingSessionParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: params.error.message }); return; }

  const [existing] = await db
    .select()
    .from(trainingSessionsTable)
    .where(and(eq(trainingSessionsTable.id, params.data.id), eq(trainingSessionsTable.clubId, clubId)));

  if (!existing) { res.status(404).json({ error: "Training session not found" }); return; }

  const body = req.body as Record<string, unknown>;

  let updateData: Record<string, unknown> = {};

  if (role === "technical_director") {
    // TD can update comment/guidelines on any session, or edit their own sessions
    if (existing.createdByUserId === userId && existing.sessionKind === "tipo") {
      const parsed = UpdateTrainingSessionBody.safeParse(body);
      if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
      updateData = { ...parsed.data };
      updateData.sessionKind = "tipo";
    }
    // TD can always add/update comment and guidelines
    if ("tdComment" in body) updateData.tdComment = body.tdComment;
    if ("tdGuidelines" in body) updateData.tdGuidelines = body.tdGuidelines;
  } else {
    const canManage = await canManageSession(existing, clubId, userId, role);
    if (!canManage) {
      res.status(403).json({ error: "Puoi modificare solo le tue sedute" });
      return;
    }
    const parsed = UpdateTrainingSessionBody.safeParse(body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
    updateData = { ...parsed.data };
  }

  if ("guideline" in body) {
    const guide=guidelineSchema.safeParse(body.guideline), old=readGuideline(existing.notes);
    if(existing.sessionKind!=="tipo" || existing.createdByUserId!==userId || !guide.success || !(await resolveAllowedClubSections(req,guide.success?guide.data.section:undefined))?.includes(guide.success?guide.data.section:"")){res.status(400).json({error:"Linea guida non valida o non modificabile"});return;}
    if(role!=="technical_director" && (!old || guide.data.sourceGuideId!==old.sourceGuideId || guide.data.principle!==old.principle || guide.data.section!==old.section)){res.sendStatus(403);return;}
    if(guide.data.sourceGuideId!==old?.sourceGuideId){res.status(400).json({error:"Il collegamento alla linea guida originale non può essere cambiato"});return;}
    updateData.notes=writeGuideline(guide.data);updateData.objectives=guide.data.principle;updateData.description=guide.data.objective;updateData.teamId=null;delete updateData.scheduledAt;updateData.location=null;
  } else if(existing.sessionKind==="tipo" && readGuideline(existing.notes)) {
    if("notes" in body || "objectives" in body || "description" in body || "teamId" in body || "scheduledAt" in body){res.status(400).json({error:"Modifica i contenuti dalla scheda linea guida"});return;}
  } else if(typeof body.notes==="string"&&body.notes.includes(GUIDELINE_MARKER)){res.status(400).json({error:"Metadati della linea guida non validi"});return;}
  if(updateData.durationMinutes!=null&&(!Number.isInteger(updateData.durationMinutes)||Number(updateData.durationMinutes)<15||Number(updateData.durationMinutes)>300)){res.status(400).json({error:"La durata della seduta deve essere un numero intero tra 15 e 300 minuti"});return;}
  if (Object.keys(updateData).length === 0) {
    const enriched = await enrichSession(existing, { clubId, userId, role });
    res.json(enriched);
    return;
  }

  const targetTeam=(updateData.teamId===undefined?existing.teamId:updateData.teamId) as number|null;
  if(targetTeam!==existing.teamId&&targetTeam){
    const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.id,targetTeam),eq(teamsTable.clubId,clubId)));
    const sections=await resolveAllowedClubSections(req,undefined);
    if(!team||(sections&&!sections.includes(team.clubSection))||(STAFF_RESTRICTED_ROLES.includes(role)&&!await canAccessTeamForRestrictedRole(clubId,userId,targetTeam))){res.status(403).json({error:"Squadra non accessibile"});return;}
  }
  const programLine=existing.notes?.split("\n").find(line=>line.startsWith(PROGRAM_MARKER));
  if(programLine){
    const nextIds=sessionTeamIds(targetTeam,(updateData.notes===undefined?existing.notes:updateData.notes) as string|null);
    const programIds=programLine.slice(PROGRAM_MARKER.length).split(",").map(Number);
    if(targetTeam!==existing.teamId||programIds.some(id=>!nextIds.includes(id))){res.status(409).json({error:"Questa seduta segue un programma congiunto. Separa o cambia la squadra di riferimento da Squadre, indicando la data."});return;}
    if(updateData.scheduledAt instanceof Date){const teams=await db.select().from(teamsTable).where(eq(teamsTable.clubId,clubId));const expected=programParticipants(teams,existing.teamId!,trainingLocalDate(updateData.scheduledAt),"");if(programIds.some(id=>!expected.includes(id))){res.status(409).json({error:"La nuova data non appartiene allo stesso programma congiunto. Verifica la separazione delle annate da Squadre."});return;}}
    if(typeof updateData.notes==="string")updateData.notes=updateData.notes.split("\n").filter(line=>!line.startsWith(PROGRAM_MARKER)).join("\n")+"\n"+programLine;
  }
  if(!await validSessionTeams(req,targetTeam,(updateData.notes===undefined?existing.notes:updateData.notes) as string|null,existing.notes)){res.status(403).json({error:"Unione di annate non autorizzata o non configurata"});return;}
  if(existing.notes===AUTO_TRAINING_MARKER&&STAFF_RESTRICTED_ROLES.includes(role))updateData.createdByUserId=userId;
  let moveIssue:string|null=null;
  const [session] = await db.transaction(async tx=>{
    for(const teamId of [...new Set([...sessionTeamIds(existing.teamId,existing.notes),...sessionTeamIds(targetTeam,(updateData.notes===undefined?existing.notes:updateData.notes) as string|null)])].sort((a,b)=>(a??0)-(b??0)))await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`training-team|${clubId}|${teamId}`}))`);
    const [current]=await tx.select({notes:trainingSessionsTable.notes}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,params.data.id),eq(trainingSessionsTable.clubId,clubId))).limit(1);
    if(current?.notes?.split("\n").find(line=>line.startsWith(PROGRAM_MARKER))!==programLine){moveIssue="Il programma congiunto è cambiato. Riapri la seduta prima di salvare.";return [];}
    if(!current||(existing.notes===AUTO_TRAINING_MARKER&&current.notes===AUTO_TRAINING_MARKER+" REMOVED"))return [];
    const targetAt=updateData.scheduledAt instanceof Date?updateData.scheduledAt:existing.scheduledAt;
    const targetKind=String(updateData.sessionKind??existing.sessionKind);
    const nextTeamIds=sessionTeamIds(targetTeam,(updateData.notes===undefined?existing.notes:updateData.notes) as string|null);
    if(targetTeam&&sessionTeamIds(existing.teamId,existing.notes).some(id=>!nextTeamIds.includes(id))){
      const players=await tx.select({id:playersTable.id,teamId:playersTable.teamId,notes:playersTable.notes,status:playersTable.status}).from(playersTable).where(eq(playersTable.clubId,clubId));
      const allowed=new Set(rosterMembers(players,nextTeamIds).map(player=>player.id));
      const recorded=resultRows<{playerId:number}>(await tx.execute(sql`SELECT player_id AS "playerId" FROM training_attendances WHERE club_id=${clubId} AND training_session_id=${existing.id}`));
      const plansExist=resultRows<{present:boolean}>(await tx.execute(sql`SELECT to_regclass('training_session_plans') IS NOT NULL AS present`))[0]?.present;
      const plan=plansExist?resultRows<{plan:Awaited<ReturnType<typeof readSessionPlan>>}>(await tx.execute(sql`SELECT plan FROM training_session_plans WHERE session_id=${existing.id} AND club_id=${clubId}`))[0]?.plan:{rotations:undefined};
      const planned=Object.values(plan?.rotations??{}).flatMap(turns=>turns.flatMap(turn=>turn.stations.flatMap(station=>station.playerIds)));
      if([...recorded.map(row=>row.playerId),...planned].some(id=>!allowed.has(id))){moveIssue="La seduta contiene presenze o gruppi di giocatori delle annate che stai togliendo. Mantieni l'unione o verifica prima questi dati: nessuna modifica è stata salvata.";return [];}
    }
    if(targetKind==="regular"&&!await consolidateSharedDrafts(tx,clubId,existing.id,sessionTeamIds(targetTeam,(updateData.notes===undefined?existing.notes:updateData.notes) as string|null),targetAt,(updateData.durationMinutes??existing.durationMinutes??90) as number))return [];
    const moved=targetTeam!==existing.teamId||Math.floor(targetAt.getTime()/60000)!==Math.floor(existing.scheduledAt.getTime()/60000)||targetKind!==existing.sessionKind;
    if(moved&&targetTeam&&targetKind==="regular"){
      const occupied=await tx.select({id:trainingSessionsTable.id}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,clubId),eq(trainingSessionsTable.teamId,targetTeam),sameTrainingMinute(trainingSessionsTable.scheduledAt,targetAt),eq(trainingSessionsTable.sessionKind,"regular"),sql`${trainingSessionsTable.status} NOT IN ('cancelled','canceled')`,sql`${trainingSessionsTable.id}<>${existing.id}`)).limit(1);
      if(occupied.length)return [];
    }
    // A moved session must not be automatically regenerated in its old slot.
    if(moved&&existing.teamId&&existing.sessionKind==="regular") {
      await ensureTrainingSuppressions(tx);
      await tx.execute(sql`INSERT INTO training_session_suppressions(club_id,team_id,scheduled_at) VALUES(${clubId},${existing.teamId},date_trunc('minute',${existing.scheduledAt.toISOString()}::timestamptz)) ON CONFLICT DO NOTHING`);
    }
    return tx.update(trainingSessionsTable).set(updateData).where(and(eq(trainingSessionsTable.id,params.data.id),eq(trainingSessionsTable.clubId,clubId))).returning();
  });
  if(!session){res.status(409).json({error:moveIssue??"La squadra di destinazione ha già una seduta in questo orario, oppure la programmazione è cambiata. Nessuna modifica è stata salvata: apri la seduta già presente nel calendario."});return;}

  const enriched = await enrichSession(session, { clubId, userId, role });
  res.json(enriched);
});

// Session-local planning never changes library exercises or other sessions.
async function planningAccess(req: Parameters<typeof resolveAllowedClubSections>[0], id: number, write: boolean) {
  const clubId=req.session.clubId, userId=req.session.userId, role=normalizeSessionRole(req.session.role);
  if(!clubId||!userId||(!canViewAllClubTrainingSessions(role)&&!STAFF_RESTRICTED_ROLES.includes(role))) return null;
  const [session]=await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,id),eq(trainingSessionsTable.clubId,clubId)));
  if(!session) return null;
  if(session.teamId) {
    const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.id,session.teamId),eq(teamsTable.clubId,clubId)));
    const sections=await resolveAllowedClubSections(req, undefined);
    if(!team||(sections&&!sections.includes(team.clubSection))) return null;
  }
  if(write) {
    if(!CAN_CREATE_ROLES.includes(role)||!(await canManageSession(session,clubId,userId,role))) return null;
  } else if(!canViewAllClubTrainingSessions(role)) {
    const assigned=await canAccessTeamForRestrictedRole(clubId,userId,session.teamId)||await assignedTrainingProgram(clubId,userId,session);
    const visible=session.createdByUserId===userId||await canManageSession(session,clubId,userId,role)||(session.sessionKind==="tipo"&&session.sentToUserIds?.includes(userId))||await canReadUniversalGuide(req,session);
    if(!assigned||!visible) return null;
  }
  return session;
}

function guestSessionAccess(req: Parameters<typeof resolveAllowedClubSections>[0], id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const role = normalizeSessionRole(req.session.role);
  if (role === "secretary") return planningAccess(req, id, false);
  if (role === "coach") return planningAccess(req, id, true);
  return null;
}

router.get("/training-sessions/:id/trial-players", requireAuth, async (req, res): Promise<void> => {
  const session = await guestSessionAccess(req, Number(req.params.id));
  if (!session?.teamId || session.sessionKind === "tipo") {
    res.status(403).json({ error: "Ospiti in prova non gestibili per questa seduta." });
    return;
  }
  res.json(await listTrainingTrials(session.clubId, sessionTeamIds(session.teamId, session.notes)));
});

router.post("/training-sessions/:id/trial-players", requireAuth, async (req, res): Promise<void> => {
  const session = await guestSessionAccess(req, Number(req.params.id));
  if (!session?.teamId || session.sessionKind === "tipo" || ["cancelled", "canceled"].includes(session.status)) {
    res.status(403).json({ error: "Ospiti in prova non gestibili per questa seduta." });
    return;
  }
  const { startsOn, endsOn, birthYear, medicalCertificate, trialWaiver } = req.body ?? {};
  const firstName = typeof req.body?.firstName === "string" ? req.body.firstName.trim() : "";
  const lastName = typeof req.body?.lastName === "string" ? req.body.lastName.trim() : "";
  const sessionDay = trainingLocalDate(session.scheduledAt);
  if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80 ||
      !validTrainingTrialDate(startsOn) || !validTrainingTrialDate(endsOn) ||
      startsOn > sessionDay || endsOn < sessionDay) {
    res.status(400).json({ error: "Inserisci nome, cognome e un periodo che includa la data della seduta." });
    return;
  }
  if ((birthYear !== undefined && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > Number(sessionDay.slice(0, 4)))) ||
      (medicalCertificate !== undefined && typeof medicalCertificate !== "boolean") ||
      (trialWaiver !== undefined && typeof trialWaiver !== "boolean")) {
    res.status(400).json({ error: "Controlla l’anno di nascita e le indicazioni su certificato medico e manleva." });
    return;
  }
  const teamId = session.teamId;
  const [team] = await db.select({ section: teamsTable.clubSection }).from(teamsTable)
    .where(and(eq(teamsTable.id, teamId), eq(teamsTable.clubId, session.clubId)));
  if (!team) {
    res.status(404).json({ error: "Squadra non trovata." });
    return;
  }
  await ensureTrainingTrials();
  const playerId = await db.transaction(async tx => {
    const [player] = await tx.insert(playersTable).values({
      clubId: session.clubId, teamId: null, firstName, lastName,
      status: TRAINING_TRIAL_STATUS, clubSection: team.section, available: true,
    }).returning({ id: playersTable.id });
    await tx.execute(sql`
      INSERT INTO training_player_trials (player_id, club_id, team_id, starts_on, ends_on,
        birth_year, medical_certificate, trial_waiver)
      VALUES (${player.id}, ${session.clubId}, ${teamId}, ${startsOn}::date, ${endsOn}::date,
        ${birthYear ?? null}, ${medicalCertificate ?? null}, ${trialWaiver ?? null})
    `);
    return player.id;
  });
  res.status(201).json({ playerId });
});

router.patch("/training-sessions/:id/trial-players/:playerId", requireAuth, async (req, res): Promise<void> => {
  const session = normalizeSessionRole(req.session.role) === "coach" ? await planningAccess(req, Number(req.params.id), true) : null;
  if (!session?.teamId || session.sessionKind === "tipo") {
    res.status(403).json({ error: "La valutazione è riservata al mister della seduta." });
    return;
  }
  const playerId = Number(req.params.playerId);
  const { score, decision } = req.body ?? {};
  if (!Number.isSafeInteger(playerId) || playerId <= 0 || !Number.isInteger(score) || score < 1 || score > 10 ||
      (decision !== "approved" && decision !== "rejected")) {
    res.status(400).json({ error: "Inserisci un punteggio da 1 a 10 e scegli l’esito della prova." });
    return;
  }
  const trials = await listTrainingTrials(session.clubId, sessionTeamIds(session.teamId, session.notes));
  const trial = trials.find(trial => trial.playerId === playerId);
  if (!trial) {
    res.status(404).json({ error: "Ospite in prova non trovato." });
    return;
  }
  if (trainingLocalDate() < trial.endsOn) {
    res.status(409).json({ error: "Puoi valutare la prova a partire dall’ultimo giorno." });
    return;
  }
  await db.execute(sql`
    UPDATE training_player_trials SET score = ${score}, decision = ${decision},
      evaluated_by = ${req.session.userId}, evaluated_at = NOW()
    WHERE player_id = ${playerId} AND club_id = ${session.clubId} AND team_id = ${trial.teamId}
  `);
  res.json({ playerId, score, decision });
});

router.get("/training-sessions/:id/roster",requireAuth,async(req,res):Promise<void>=>{
 const session=await planningAccess(req,Number(req.params.id),false);if(!session){res.status(403).json({error:"Seduta non accessibile"});return;}
 const players=await db.select().from(playersTable).where(eq(playersTable.clubId,session.clubId));
 const teams=await db.select({id:teamsTable.id,name:teamsTable.name}).from(teamsTable).where(eq(teamsTable.clubId,session.clubId));
 const guests = new Map((await trainingTrialsForSession(session)).map(trial => [trial.playerId, trial.teamId]));
 const roster = rosterMembers(players, sessionTeamIds(session.teamId, session.notes));
 roster.push(...players.filter(player => guests.has(player.id)));
 if (req.query.includeRecorded === "1") {
   const recorded = new Set((await readSessionAttendance(session.clubId, session.id)).recordedPlayerIds);
   roster.push(...players.filter(player => isArchivedPlayer(player) && recorded.has(player.id)));
 }
 if(req.query.groups==="1"){
   if (!canManageTrainingWorkGroups(normalizeSessionRole(req.session.role))) { res.status(403).json({ error: "Gruppi di lavoro riservati allo staff tecnico" }); return; }
   const ids=sessionTeamIds(session.teamId,session.notes);
   const exists=resultRows<{present:boolean}>(await db.execute(sql`SELECT to_regclass('training_roster_groups') IS NOT NULL AND to_regclass('training_roster_group_players') IS NOT NULL AS present`))[0]?.present;
   const groups=exists&&ids.length?resultRows<{id:number;name:string;criterion:string;birthYear:number|null;playerIds:number[]}>(await db.execute(sql`SELECT g.id,g.name,g.criterion,g.birth_year AS "birthYear",coalesce(array_agg(m.player_id) FILTER (WHERE m.player_id IS NOT NULL),'{}'::int[]) AS "playerIds" FROM training_roster_groups g LEFT JOIN training_roster_group_players m ON m.group_id=g.id WHERE g.club_id=${session.clubId} AND g.kind='work' AND NOT g.archived AND g.anchor_team_id IN (${sql.join(ids.map(id=>sql`${id}`),sql`,`)}) GROUP BY g.id,g.name,g.criterion,g.birth_year`)):[];
   res.json({workGroups:groups.map(group=>({...group,playerIds:roster.filter(player=>group.criterion==="year"?playerBirthYear(player.dateOfBirth)===group.birthYear:group.playerIds.includes(player.id)).map(player=>player.id)}))});return;
 }
 res.json(roster.map(player=>({id:player.id,firstName:player.firstName,lastName:player.lastName,dateOfBirth:player.dateOfBirth,teamId:guests.get(player.id)??player.teamId,teamName:guests.has(player.id)?"Ospite in prova":teams.find(team=>team.id===player.teamId)?.name??null,available:player.available,position:player.position,jerseyNumber:player.jerseyNumber,status:player.status,unavailabilityReason:player.unavailabilityReason,availabilityOverrideActive:player.availabilityOverrideActive,availabilityOverrideFrom:player.availabilityOverrideFrom,availabilityOverrideUntil:player.availabilityOverrideUntil})));
});

router.get("/training-sessions/:id/participants",requireAuth,async(req,res):Promise<void>=>{
 const id=Number(req.params.id);if(!Number.isInteger(id)||id<=0){res.status(400).json({error:"Seduta non valida"});return;}
 const session=await planningAccess(req,id,false);if(!session){res.status(403).json({error:"Seduta non accessibile"});return;}
 const players=await db.select({id:playersTable.id,teamId:playersTable.teamId,notes:playersTable.notes,status:playersTable.status}).from(playersTable).where(eq(playersTable.clubId,session.clubId));
 const ids=new Set(rosterMembers(players,sessionTeamIds(session.teamId,session.notes)).map(player=>player.id));
 const state=await readSessionEligibility(session.clubId,session);
 for (const guestId of state.guestPlayerIds) ids.add(guestId);
 const presentPlayerIds = state.presentPlayerIds.filter(id => ids.has(id));
 const recordedPlayerIds = state.recordedPlayerIds.filter(id => ids.has(id));
 res.json({
   blockedPlayerIds: state.blockedPlayerIds.filter(id => ids.has(id)),
   presentPlayerIds,
   recordedPlayerIds,
   total: ids.size,
   beforeAppello: state.beforeAppello,
   afterAppello: {
     present: presentPlayerIds.length,
     absent: state.absentPlayerIds.filter(id => ids.has(id)).length,
     injured: state.injuredPlayerIds.filter(id => ids.has(id)).length,
     pending: ids.size - recordedPlayerIds.length,
   },
 });
});
router.get("/training-sessions/:id/planning",requireAuth,async(req,res):Promise<void>=>{
  const id=Number(req.params.id);
  if(!Number.isInteger(id)||id<=0){res.status(400).json({error:"Seduta non valida"});return;}
  const session=await planningAccess(req,id,false);
  if(!session){res.status(403).json({error:"Seduta non accessibile"});return;}
  const plan=await readSessionPlan(id,session.clubId);
  const exercises=await planningExercises(id,session.clubId);
  const attendance=await readSessionEligibility(session.clubId,session);
  const rotations=resolvedStationRotations(plan,exercises,attendance.blockedPlayerIds); res.json({...plan,rotations,version:planningVersion(plan,attendance.blockedPlayerIds,exercises),timings:rotationTimings(exercises,rotations)});
});
router.put("/training-sessions/:id/planning",requireAuth,async(req,res):Promise<void>=>{
  const id=Number(req.params.id), recoveries=req.body?.recoveries;
  if(!Number.isInteger(id)||id<=0||!Array.isArray(recoveries)||recoveries.length!==2||recoveries.some(value=>typeof value!=="number"||!Number.isFinite(value)||value<0||value>300)||typeof req.body.recalculate!=="boolean") {res.status(400).json({error:"Recuperi non validi"});return;}
  const session=await planningAccess(req,id,true);
  if(!session){res.status(403).json({error:"Non puoi preparare questa seduta"});return;}
  await ensureSessionPlans();
  await ensureParentTrainingAvailabilityTable();
  await ensureTrainingTrials();
  let attendanceIds:number[]=[],savedVersion="";
  try {
    const plan=await db.transaction(async tx=>{
      await tx.execute(sql`SELECT id FROM training_sessions WHERE id=${id} AND club_id=${session.clubId} FOR UPDATE`);
      const [current]=await tx.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,id),eq(trainingSessionsTable.clubId,session.clubId)));
      if(!current) throw new Error("Seduta non disponibile");
      const old = await readSessionPlan(id, session.clubId, tx);
      const exercises = await planningExercises(id, session.clubId, tx);
      const eligibility = await readSessionEligibility(session.clubId,current,tx);
      attendanceIds = eligibility.blockedPlayerIds;
      if(req.body.version!==undefined&&req.body.version!==planningVersion(old,attendanceIds,exercises))throw Error("CONFLICT:La pianificazione è cambiata. Riapri la seduta prima di salvare le stazioni.");
      const players=await tx.select({id:playersTable.id,teamId:playersTable.teamId,notes:playersTable.notes,status:playersTable.status}).from(playersTable).where(eq(playersTable.clubId,session.clubId));
      const allowed = [...rosterMembers(players, sessionTeamIds(current.teamId, current.notes)).map(player => player.id), ...eligibility.guestPlayerIds].filter(id => !attendanceIds.includes(id));
      const rotations: TrainingRotations = req.body.rotations === undefined
        ? restrictTrainingRotationPlayers(resolvedStationRotations(old, exercises, attendanceIds), allowed)
        : req.body.rotations;
      const issue=validateTrainingRotations(rotations,exercises.map(ex=>({id:ex.id,phase:ex.phase??null})),allowed);
      if(issue)throw Error(issue);
      const next = req.body.recalculate
        ? recalculateRotationPlan(current.durationMinutes ?? 0, recoveries as [number, number], exercises, rotations)
        : { ...old, recoveries: recoveries as [number, number], rotations, timings: rotationTimings(exercises, rotations) };
      next.stationSources=stationSources(planningActivities(exercises));
      await tx.execute(sql`INSERT INTO training_session_plans(session_id,club_id,plan) VALUES(${id},${session.clubId},${JSON.stringify(next)}::jsonb) ON CONFLICT(session_id) DO UPDATE SET plan=EXCLUDED.plan,updated_at=now() WHERE training_session_plans.club_id=${session.clubId}`);
      savedVersion=planningVersion(next,attendanceIds,exercises);
      return next;
    });
    res.json({...plan,version:savedVersion});
  } catch(error) {const message=error instanceof Error?error.message:"Pianificazione non valida";res.status(message.startsWith("CONFLICT:")?409:400).json({error:message.replace(/^CONFLICT:/,"")});}
});

// Confirmation snapshot is checked again under the same lock as deletion.
router.get("/training-sessions/:id/deletion-summary",requireAuth,async(req,res):Promise<void>=>{
  const id=Number(req.params.id);
  if(!Number.isInteger(id)||id<=0){res.status(400).json({error:"Seduta non valida"});return;}
  const session=await planningAccess(req,id,!["admin","presidente"].includes(normalizeSessionRole(req.session.role)));
  if(!session){res.status(403).json({error:"Seduta non eliminabile dal tuo profilo"});return;}
  const summary=await db.transaction(tx=>trainingDeletionSummary(tx,session.clubId,id));
  if(!summary){res.status(404).json({error:"Seduta non trovata"});return;}res.json(summary);
});
router.delete("/training-sessions/:id",requireAuth,async(req,res):Promise<void>=>{
  const id=Number(req.params.id);
  if(!Number.isInteger(id)||id<=0){res.status(400).json({error:"Seduta non valida"});return;}
  const session=await planningAccess(req,id,!["admin","presidente"].includes(normalizeSessionRole(req.session.role)));
  if(!session){res.status(403).json({error:"Seduta non eliminabile dal tuo profilo"});return;}
  const confirmation=req.body?.confirmation;
  if(!confirmation||typeof confirmation.version!=="string"||!Number.isInteger(confirmation.exerciseCount)||!Number.isInteger(confirmation.attendanceCount)){res.status(409).json({error:"Verifica i dati della seduta e conferma prima di eliminarla"});return;}
  const removed=await db.transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`training-team|${session.clubId}|${session.teamId}`}))`);
    await tx.execute(sql`SELECT id FROM training_sessions WHERE id=${id} AND club_id=${session.clubId} FOR UPDATE`);
    const summary=await trainingDeletionSummary(tx,session.clubId,id);
    if(!summary||summary.version!==confirmation.version||summary.exerciseCount!==confirmation.exerciseCount||summary.attendanceCount!==confirmation.attendanceCount)return false;
    if(session.teamId&&session.sessionKind==="regular"){
      await ensureTrainingSuppressions(tx);
      await tx.execute(sql`INSERT INTO training_session_suppressions(club_id,team_id,scheduled_at) VALUES(${session.clubId},${session.teamId},date_trunc('minute',${session.scheduledAt.toISOString()}::timestamptz)) ON CONFLICT DO NOTHING`);
    }
    await tx.delete(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,id),eq(trainingSessionsTable.clubId,session.clubId)));
    return true;
  });
  if(!removed){res.status(409).json({error:"La seduta è cambiata: rileggi i dati e conferma nuovamente"});return;}res.sendStatus(204);
});

// ── Training Directives ──────────────────────────────────────────────────────

let directiveTypesReady: Promise<unknown> | undefined;
function ensureDirectiveTypes(){return directiveTypesReady ??= db.execute(sql`CREATE TABLE IF NOT EXISTS training_directive_types (club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE, label text NOT NULL, normalized_label text NOT NULL, PRIMARY KEY(club_id,normalized_label))`).catch(error=>{directiveTypesReady=undefined;throw error;});}
router.get("/training-directive-types",requireAuth,async(req,res)=>{
  if(req.session.role!=="technical_director"){res.sendStatus(403);return;}
  await ensureDirectiveTypes();
  const rows=resultRows<{label:string}>(await db.execute(sql`SELECT label FROM training_directive_types WHERE club_id=${req.session.clubId!} ORDER BY label`));
  const previous=await db.select({type:trainingDirectivesTable.type}).from(trainingDirectivesTable).where(eq(trainingDirectivesTable.clubId,req.session.clubId!));
  const defaults=DIRECTIVE_TYPES.map(([value,label])=>({value,label}));
  const custom=[...rows.map(row=>row.label),...previous.map(row=>row.type)].filter(value=>!defaults.some(item=>item.value===value));
  res.json([...defaults,...[...new Set(custom)].map(value=>({value,label:value}))]);
});
router.post("/training-directive-types",requireAuth,async(req,res)=>{
  if(req.session.role!=="technical_director"){res.sendStatus(403);return;}
  const label=typeof req.body.label==="string"?req.body.label.trim().replace(/\s+/g," ").normalize("NFC"):"";
  if(!label||label.length>80){res.status(400).json({error:"Inserisci una tipologia da 1 a 80 caratteri"});return;}
  const existing=DIRECTIVE_TYPES.find(([,text])=>text.toLocaleLowerCase("it")===label.toLocaleLowerCase("it"));
  if(existing){res.json({value:existing[0],label:existing[1]});return;}
  await ensureDirectiveTypes();
  const rows=resultRows<{label:string}>(await db.execute(sql`INSERT INTO training_directive_types(club_id,label,normalized_label) VALUES(${req.session.clubId!},${label},${label.toLocaleLowerCase("it")}) ON CONFLICT(club_id,normalized_label) DO UPDATE SET label=training_directive_types.label RETURNING label`));
  res.status(201).json({value:rows[0].label,label:rows[0].label});
});

// GET directives (TD gets all they created; others get those sent to them)
router.get("/training-directives", requireAuth, async (req, res): Promise<void> => {
  const role = req.session.role ?? "";
  const userId = req.session.userId!;
  const clubId = req.session.clubId!;

  if (role === "secretary" || role === "admin" || role === "presidente" || role === "director") {
    res.json([]);
    return;
  }

  let directives;
  if (role === "technical_director") {
    directives = await db
      .select()
      .from(trainingDirectivesTable)
      .where(eq(trainingDirectivesTable.clubId, clubId))
      .orderBy(desc(trainingDirectivesTable.createdAt));
  } else {
    directives = await db
      .select()
      .from(trainingDirectivesTable)
      .where(
        and(
          eq(trainingDirectivesTable.clubId, clubId),
          sql`${trainingDirectivesTable.sentToUserIds}::jsonb @> ${JSON.stringify([userId])}::jsonb`
        )
      )
      .orderBy(desc(trainingDirectivesTable.createdAt));
  }

  res.json(directives);
});

// POST new directive (TD only)
router.post("/training-directives", requireAuth, async (req, res): Promise<void> => {
  if (req.session.role !== "technical_director") {
    res.status(403).json({ error: "Solo il direttore tecnico può inviare direttive" });
    return;
  }

  const body = req.body as {
    title: string;
    message: string;
    type?: string;
    sentToUserIds: number[];
    scheduledFor?: string;
  };

  if (!body.title || !body.message || !Array.isArray(body.sentToUserIds)) {
    res.status(400).json({ error: "title, message e sentToUserIds sono obbligatori" });
    return;
  }

  const period=directivePeriodSchema.safeParse(req.body.period);
  // Old API callers can retain a valid single reference date; new directives require a period.
  if(!period.success && (req.body.period!==undefined || !directiveDate.safeParse(body.scheduledFor).success)){res.status(400).json({error:"Indica un periodo valido dal/al"});return;}
  if(typeof body.title!=="string"||!body.title.trim()||body.title.length>160||typeof body.message!=="string"||!body.message.trim()||body.message.length>12000000||!body.sentToUserIds.length||body.sentToUserIds.some(id=>!Number.isSafeInteger(id)||id<=0)||typeof (body.type??"general")!=="string"||(body.type??"").length>80){res.status(400).json({error:"Completa titolo, tipologia, messaggio e destinatari"});return;}
  const members=await db.select({id:clubMembershipsTable.userId}).from(clubMembershipsTable).where(and(eq(clubMembershipsTable.clubId,req.session.clubId!),inArray(clubMembershipsTable.userId,body.sentToUserIds),inArray(clubMembershipsTable.role,STAFF_RESTRICTED_ROLES)));
  if(new Set(members.map(row=>row.id)).size!==new Set(body.sentToUserIds).size){res.status(400).json({error:"Destinatari non validi per questa società"});return;}
  if(period.success&&period.data.guideSessionId){
    const [source]=await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,req.session.clubId!),eq(trainingSessionsTable.id,period.data.guideSessionId)));
    if(!source||source.sessionKind!=="tipo"||body.sentToUserIds.some(id=>source.createdByUserId!==id&&!source.sentToUserIds?.includes(id))){res.status(400).json({error:"Scegli una linea guida accessibile a tutti i destinatari"});return;}
  }
  const [directive] = await db
    .insert(trainingDirectivesTable)
    .values({
      clubId: req.session.clubId!,
      createdByUserId: req.session.userId!,
      title: body.title,
      message: body.message,
      type: body.type ?? "general",
      sentToUserIds: body.sentToUserIds,
      scheduledFor: period.success ? JSON.stringify(period.data) : body.scheduledFor ?? null,
    })
    .returning();

  res.status(201).json(directive);
});

// DELETE directive (TD only)
router.delete("/training-directives/:id", requireAuth, async (req, res): Promise<void> => {
  if (req.session.role !== "technical_director") {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }

  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "ID non valido" }); return; }

  await db
    .delete(trainingDirectivesTable)
    .where(and(eq(trainingDirectivesTable.id, id), eq(trainingDirectivesTable.clubId, req.session.clubId!)));

  res.sendStatus(204);
});

// ── Dashboard Stats ────────────────────────────────────────────────────────

router.get("/dashboard/stats", requireAuth, async (req, res): Promise<void> => {
  const clubId = Number(req.session.clubId);
  const userId = Number(req.session.userId);
  const role = String(req.session.role ?? "");
  if (!Number.isFinite(clubId) || clubId <= 0 || !Number.isFinite(userId)) {
    res.status(400).json({ error: "Sessione club non valida" });
    return;
  }
  const sectionFilter = isClubWideListRole(role) ? undefined : req.session.section;
  const now = new Date();

  let assignedTeamIds: number[] | undefined;
  if (!isClubWideListRole(role) && DASHBOARD_ASSIGNMENT_SCOPED_NORM.has(normalizeSessionRole(role))) {
    const rows = await db
      .select({ teamId: teamStaffAssignmentsTable.teamId })
      .from(teamStaffAssignmentsTable)
      .where(and(
        eq(teamStaffAssignmentsTable.userId, userId),
        eq(teamStaffAssignmentsTable.clubId, clubId),
      ));
    assignedTeamIds = rows.map(r => r.teamId);
  }

  let sectionTeamIds: number[] | undefined;
  if (sectionFilter) {
    const rows = await db.select({ id: teamsTable.id }).from(teamsTable)
      .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, sectionFilter)));
    sectionTeamIds = rows.map(r => r.id);
  }

  let effectiveTeamIds: number[] | undefined;
  if (assignedTeamIds !== undefined && sectionTeamIds !== undefined) {
    effectiveTeamIds = assignedTeamIds.filter(id => sectionTeamIds!.includes(id));
  } else if (assignedTeamIds !== undefined) {
    effectiveTeamIds = assignedTeamIds;
  } else if (sectionTeamIds !== undefined) {
    effectiveTeamIds = sectionTeamIds;
  }

  // DT / DG: se la sezione in sessione non ha squadre, senza questo restano 0 squadre ma N membri (query membri senza filtro sezione).
  if (isClubWideListRole(role) && effectiveTeamIds !== undefined && effectiveTeamIds.length === 0) {
    effectiveTeamIds = undefined;
  }

  const teamIdWhere = effectiveTeamIds !== undefined
    ? effectiveTeamIds.length > 0
      ? and(eq(teamsTable.clubId, clubId), inArray(teamsTable.id, effectiveTeamIds))
      : and(eq(teamsTable.clubId, clubId), sql`false`)
    : eq(teamsTable.clubId, clubId);

  const playerIdWhere = effectiveTeamIds !== undefined
    ? effectiveTeamIds.length > 0
      ? and(eq(playersTable.clubId, clubId), inArray(playersTable.teamId, effectiveTeamIds))
      : and(eq(playersTable.clubId, clubId), sql`false`)
    : eq(playersTable.clubId, clubId);

  const [teamsCount] = await db.select({ count: sql<number>`count(*)::int` }).from(teamsTable).where(teamIdWhere);
  const [playersCount] = await db.select({ count: sql<number>`count(*)::int` }).from(playersTable).where(and(playerIdWhere, sql`${playersTable.status} IS DISTINCT FROM ${TRAINING_TRIAL_STATUS}`));

  const [membersCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(clubMembershipsTable)
    .where(eq(clubMembershipsTable.clubId, clubId));

  if (role === "admin") {
    res.json(GetDashboardStatsResponse.parse({ totalTeams: teamsCount?.count ?? 0, totalPlayers: playersCount?.count ?? 0, totalMembers: membersCount?.count ?? 0, upcomingTrainingSessions: 0, recentTrainingSessions: [] }));
    return;
  }

  const trainingBase = effectiveTeamIds !== undefined
    ? effectiveTeamIds.length > 0
      ? and(eq(trainingSessionsTable.clubId, clubId), inArray(trainingSessionsTable.teamId, effectiveTeamIds))
      : and(eq(trainingSessionsTable.clubId, clubId), sql`false`)
    : eq(trainingSessionsTable.clubId, clubId);

  const [upcomingCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(trainingSessionsTable)
    .where(and(trainingBase as any, gte(trainingSessionsTable.scheduledAt, now), eq(trainingSessionsTable.status, "scheduled")));

  const recentSessions = await db
    .select()
    .from(trainingSessionsTable)
    .where(trainingBase)
    .orderBy(desc(trainingSessionsTable.scheduledAt))
    .limit(5);

  const enrichedSessions = await Promise.all(recentSessions.map((session) => enrichSession(session, { clubId, userId, role })));

  res.json(GetDashboardStatsResponse.parse({
    totalTeams: teamsCount?.count ?? 0,
    totalPlayers: playersCount?.count ?? 0,
    totalMembers: membersCount?.count ?? 0,
    upcomingTrainingSessions: upcomingCount?.count ?? 0,
    recentTrainingSessions: enrichedSessions,
  }));
});

export default router;
