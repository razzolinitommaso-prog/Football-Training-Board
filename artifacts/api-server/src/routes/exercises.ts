import { compareTeamCategories } from "@workspace/api-zod";
import { canReadUniversalGuide } from "../lib/training-guideline-access";
import { isArchivedPlayer } from "@workspace/api-zod";
import { assignedTrainingProgram } from "../lib/training-program-access";
import { Router, type IRouter } from "express";
import {
  db,
  exercisesTable,
  playersTable,
  trainingSessionsTable,
  trainingSessionExercisesTable,
  trainingGuidelinesTable,
  teamsTable,
  teamStaffAssignmentsTable,
  usersTable,
  clubMembershipsTable,
} from "@workspace/db";
import { eq, and, desc, asc, inArray, isNull, or, lt, sql } from "drizzle-orm";
import { WITHDRAWN_PLAYER_STATUS, mergeBoardMaterials, attendanceExerciseView,boardPlayerIds,sessionTeamIds, assignStationPlayers, firstStationAssignment, reconcileStationOrganization, stationAllocationProposal, stationSources, TRAINING_ROTATION_PHASES, type RotationPhase } from "@workspace/api-zod";
import {rosterMembers} from "../lib/training-roster-policy";
import { ensureTrainingTrials, TRAINING_TRIAL_STATUS } from "../lib/training-trials";
import { ensureParentTrainingAvailabilityTable } from "../lib/training-availability";
import { ensureSessionPlans, planningActivities, planningExercises, planningVersion, readSessionPlan, resolvedStationRotations, rotationTimings } from "../lib/training-session-planning";
import { readSessionEligibility } from "../lib/training-session-attendance";
import { resolveAllowedClubSections, normalizeSessionRole, isClubWideListRole } from "../lib/club-scope";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();
const STAFF_RESTRICTED_ROLES = ["coach", "fitness_coach", "athletic_director"];
const EXERCISE_ELEVATED_ROLES = ["admin", "presidente", "director", "technical_director"];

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

/**
 * Risolve lo stato della lavagna applicando la priorità:
 * 1. statoLavagnaJson  (primario)
 * 2. drawingElementsJson (legacy, deprecated)
 * 3. drawingData (legacy, deprecated)
 */
function resolveStatoLavagna(ex: typeof exercisesTable.$inferSelect): string | null {
  return ex.statoLavagnaJson ?? ex.drawingElementsJson ?? ex.drawingData ?? null;
}

/**
 * Arricchisce un exercise con il campo virtuale _statoLavagnaRisolto
 * (fallback trasparente, i campi originali restano inalterati)
 */
function withResolvedBoard<T extends typeof exercisesTable.$inferSelect>(ex: T) {
  return { ...ex, _statoLavagnaRisolto: resolveStatoLavagna(ex) };
}

async function getAssignedTeamIds(clubId: number, userId: number) {
  const assigned = await db
    .select({ teamId: teamStaffAssignmentsTable.teamId })
    .from(teamStaffAssignmentsTable)
    .where(and(eq(teamStaffAssignmentsTable.userId, userId), eq(teamStaffAssignmentsTable.clubId, clubId)));
  const coached = await db
    .select({ id: teamsTable.id })
    .from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.coachId, userId)));
  return [...new Set([...assigned.map((a) => a.teamId), ...coached.map((t) => t.id)])];
}

async function canAccessTeamForRestrictedRole(clubId: number, userId: number, teamId: number | null): Promise<boolean> {
  if (!teamId) return true;
  const ids = await getAssignedTeamIds(clubId, userId);
  return ids.includes(teamId);
}

async function getPrimaryCoachTeamIds(clubId: number, userId: number): Promise<number[]> {
  const coached = await db
    .select({ id: teamsTable.id })
    .from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.coachId, userId)));

  const [membership] = await db
    .select({ role: clubMembershipsTable.role, staffRole: clubMembershipsTable.staffRole })
    .from(clubMembershipsTable)
    .where(and(eq(clubMembershipsTable.clubId, clubId), eq(clubMembershipsTable.userId, userId)));

  if (membership?.role !== "coach") return coached.map((team) => team.id);

  const assignedIds = await getAssignedTeamIds(clubId, userId);
  if (assignedIds.length === 0) return coached.map((team) => team.id);

  const assignedTeams = await db
    .select({ id: teamsTable.id, clubSection: teamsTable.clubSection })
    .from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), inArray(teamsTable.id, assignedIds)));

  const primaryByRole = assignedTeams
    .filter((team) => staffRoleForSection(membership.staffRole, team.clubSection) === "primo_allenatore")
    .map((team) => team.id);

  return [...new Set([...coached.map((team) => team.id), ...primaryByRole])];
}


async function programExerciseAccess(clubId:number,userId:number,role:string,rawSession:unknown,teamId:number|null,exerciseId?:number){
 if(!STAFF_RESTRICTED_ROLES.includes(role))return false;const id=Number(rawSession);if(!Number.isInteger(id)||id<=0)return false;
 const [session]=await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,id),eq(trainingSessionsTable.clubId,clubId)));
 if(!session||session.teamId!==teamId||!await assignedTrainingProgram(clubId,userId,session))return false;
 if(exerciseId){const [link]=await db.select({id:trainingSessionExercisesTable.id}).from(trainingSessionExercisesTable).where(and(eq(trainingSessionExercisesTable.trainingSessionId,id),eq(trainingSessionExercisesTable.exerciseId,exerciseId)));if(!link)return false;}
 return true;
}

async function canManageExercise(
  ex: typeof exercisesTable.$inferSelect,
  clubId: number,
  userId: number,
  role: string,
): Promise<boolean> {
  if (STAFF_RESTRICTED_ROLES.includes(role) && ex.createdByUserId !== userId) {
    const proposal = await db.select({ id: trainingSessionsTable.id }).from(trainingSessionExercisesTable)
      .innerJoin(trainingSessionsTable, eq(trainingSessionsTable.id, trainingSessionExercisesTable.trainingSessionId))
      .where(and(eq(trainingSessionExercisesTable.exerciseId, ex.id), eq(trainingSessionsTable.clubId, clubId), eq(trainingSessionsTable.sessionKind, "tipo"))).limit(1);
    if (proposal.length) return false;
  }
  if (role === "technical_director") {
    const operational = await db.select({ id: trainingSessionsTable.id }).from(trainingSessionExercisesTable)
      .innerJoin(trainingSessionsTable, eq(trainingSessionsTable.id, trainingSessionExercisesTable.trainingSessionId))
      .where(and(eq(trainingSessionExercisesTable.exerciseId, ex.id), eq(trainingSessionsTable.clubId, clubId), eq(trainingSessionsTable.sessionKind, "regular"))).limit(1);
    if (operational.length) return false;
  }
  if (EXERCISE_ELEVATED_ROLES.includes(role)) return true;
  if (ex.createdByUserId === null || ex.createdByUserId === userId) return true;
  if (!STAFF_RESTRICTED_ROLES.includes(role) || !ex.teamId) return false;
  const primaryCoachTeamIds = await getPrimaryCoachTeamIds(clubId, userId);
  return primaryCoachTeamIds.includes(ex.teamId);
}

async function enrichExercise(
  ex: typeof exercisesTable.$inferSelect,
  viewer?: { clubId: number; userId: number; role: string },
) {
  let creatorName: string | null = null;
  if (ex.createdByUserId) {
    const [creator] = await db.select().from(usersTable).where(eq(usersTable.id, ex.createdByUserId));
    if (creator) creatorName = `${creator.firstName} ${creator.lastName}`;
  }
  let originalCreatedByName: string | null = null;
  if (ex.sourceExerciseId) {
    const [source] = await db.select().from(exercisesTable).where(eq(exercisesTable.id, ex.sourceExerciseId));
    if (source?.createdByUserId) {
      const [sourceCreator] = await db.select().from(usersTable).where(eq(usersTable.id, source.createdByUserId));
      if (sourceCreator) originalCreatedByName = `${sourceCreator.firstName} ${sourceCreator.lastName}`;
    }
  }
  const canEdit = viewer ? await canManageExercise(ex, viewer.clubId, viewer.userId, viewer.role) : undefined;
  return { ...withResolvedBoard(ex), creatorName, originalCreatedByName, canEdit };
}

router.get("/exercises", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const conditions = [eq(exercisesTable.clubId, clubId)];
  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const assignedTeamIds = await getAssignedTeamIds(clubId, userId);
    const teamScope =
      assignedTeamIds.length > 0
        ? or(inArray(exercisesTable.teamId, assignedTeamIds), isNull(exercisesTable.teamId))
        : isNull(exercisesTable.teamId);
    conditions.push(teamScope as any);
  }
  let exercises = await db
    .select()
    .from(exercisesTable)
    .where(and(...conditions))
    .orderBy(desc(exercisesTable.createdAt));
  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const primaryCoachTeamIds = await getPrimaryCoachTeamIds(clubId, userId);
    exercises = exercises.filter((ex) => (
      ex.createdByUserId === null ||
      ex.createdByUserId === userId ||
      (!!ex.teamId && primaryCoachTeamIds.includes(ex.teamId))
    ));
  }
  // Reuse only authorized source exercises actually linked to an earlier session.
  let previousUses = new Map<number, { usedAt: string; sessionTitle: string }>();
  if (req.query.reuseForSessionId !== undefined) {
    if (!isClubWideListRole(role) && !STAFF_RESTRICTED_ROLES.includes(role)) { res.status(403).json({ error: "Archivio non accessibile" }); return; }
    const sessionId = Number(req.query.reuseForSessionId);
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) { res.status(400).json({ error: "Seduta non valida" }); return; }
    const [target] = await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id, sessionId), eq(trainingSessionsTable.clubId, clubId)));
    if (!target) { res.status(404).json({ error: "Seduta non trovata" }); return; }
    const [team] = target.teamId ? await db.select().from(teamsTable).where(and(eq(teamsTable.id, target.teamId), eq(teamsTable.clubId, clubId))) : [];
    const allowedSections = await resolveAllowedClubSections(req, undefined);
    if ((allowedSections && (!team?.clubSection || !allowedSections.includes(team.clubSection))) ||
      (STAFF_RESTRICTED_ROLES.includes(role) && !await canAccessTeamForRestrictedRole(clubId, userId, target.teamId) && !await assignedTrainingProgram(clubId, userId, target))) {
      res.status(403).json({ error: "Seduta non accessibile" }); return;
    }
    if (!team?.clubSection || !exercises.length) { res.json([]); return; }
    const uses = await db.select({ exerciseId: trainingSessionExercisesTable.exerciseId, usedAt: trainingSessionsTable.scheduledAt, sessionTitle: trainingSessionsTable.title, status: trainingSessionsTable.status })
      .from(trainingSessionExercisesTable)
      .innerJoin(trainingSessionsTable, eq(trainingSessionExercisesTable.trainingSessionId, trainingSessionsTable.id))
      .innerJoin(teamsTable, eq(trainingSessionsTable.teamId, teamsTable.id))
      .where(and(eq(trainingSessionsTable.clubId, clubId), eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, team.clubSection), lt(trainingSessionsTable.scheduledAt, target.scheduledAt), inArray(trainingSessionExercisesTable.exerciseId, exercises.map(ex => ex.id))))
      .orderBy(desc(trainingSessionsTable.scheduledAt));
    for (const use of uses) if (!previousUses.has(use.exerciseId) && !["cancelled", "canceled"].includes(use.status)) previousUses.set(use.exerciseId, { usedAt: use.usedAt.toISOString(), sessionTitle: use.sessionTitle });
    exercises = exercises.filter(ex => previousUses.has(ex.id));
  }
  const enriched = await Promise.all(exercises.map(async (ex) => ({ ...await enrichExercise(ex, { clubId, userId, role }), ...previousUses.get(ex.id) })));
  res.json(enriched);
});

router.get("/exercises/drafts", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const conditions = [eq(exercisesTable.clubId, clubId), eq(exercisesTable.isDraft, true)];
  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const assignedTeamIds = await getAssignedTeamIds(clubId, userId);
    const teamScope =
      assignedTeamIds.length > 0
        ? or(inArray(exercisesTable.teamId, assignedTeamIds), isNull(exercisesTable.teamId))
        : isNull(exercisesTable.teamId);
    // Drafts must be strictly owned by the current user (no legacy fallback),
    // otherwise staff may see other people's unfinished work.
    conditions.push(eq(exercisesTable.createdByUserId, userId));
    conditions.push(teamScope as any);
  }
  const drafts = await db
    .select({
      id: exercisesTable.id,
      title: exercisesTable.title,
      trainingDay: exercisesTable.trainingDay,
      createdByUserId: exercisesTable.createdByUserId,
    })
    .from(exercisesTable)
    .where(and(...conditions))
    .orderBy(desc(exercisesTable.createdAt));
  res.json(drafts);
});

// Teams available to the current user for exercise tagging
// IMPORTANT: must be defined BEFORE /exercises/:id to avoid route capture
router.get("/exercises/my-teams", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const adminRoles = ["admin", "presidente", "director", "technical_director"];

  if (adminRoles.includes(role)) {
    const teams = await db.select({ id: teamsTable.id, name: teamsTable.name, clubSection: teamsTable.clubSection })
      .from(teamsTable).where(eq(teamsTable.clubId, clubId)).orderBy(asc(teamsTable.name));
    res.json(teams.sort(compareTeamCategories)); return;
  }

  // Staff assignments
  const assigned = await db.select({ teamId: teamStaffAssignmentsTable.teamId })
    .from(teamStaffAssignmentsTable)
    .where(and(eq(teamStaffAssignmentsTable.userId, userId), eq(teamStaffAssignmentsTable.clubId, clubId)));
  // Direct coach teams
  const coached = await db.select({ id: teamsTable.id })
    .from(teamsTable).where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.coachId, userId)));

  const ids = [...new Set([...assigned.map(a => a.teamId), ...coached.map(t => t.id)])];
  if (ids.length === 0) { res.json([]); return; }

  const teams = await db.select({ id: teamsTable.id, name: teamsTable.name, clubSection: teamsTable.clubSection })
    .from(teamsTable).where(and(eq(teamsTable.clubId, clubId), inArray(teamsTable.id, ids))).orderBy(asc(teamsTable.name));
  res.json(teams.sort(compareTeamCategories));
});

// GET single exercise — defined AFTER named sub-paths (drafts, my-teams) to avoid capture
router.get("/exercises/:id", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [exercise] = await db.select().from(exercisesTable)
    .where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId)));
  if (!exercise) { res.status(404).json({ error: "Exercise not found" }); return; }
  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const hasTeamAccess = await canAccessTeamForRestrictedRole(clubId, userId, exercise.teamId ?? null);
    if (!hasTeamAccess) {
      res.status(403).json({ error: "La squadra di questa stazione non è assegnata al tuo profilo" });
      return;
    }
  }
  res.json(await enrichExercise(exercise, { clubId, userId, role }));
});

router.post("/exercises", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const {
    title, category, description, durationMinutes, playersRequired, equipment,
    // Legacy fields (deprecated) — mantenuti per retrocompatibilità, NON usati come fonte primaria
    drawingData, drawingElementsJson,
    // Fonte primaria lavagna
    statoLavagnaJson,
    // Anteprima immagine — predisposizione campo
    immagineAnteprima,
    voiceNoteData, videoNoteData, caricaRosaIntera, scegliGiocatori, selectedPlayerIdsJson, isDraft, teamId, trainingDay, trainingSession, principio, trainingPhase,
    sourceExerciseId,
  } = req.body;
  if (!title) { res.status(400).json({ error: "title required" }); return; }
  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const hasTeamAccess = await canAccessTeamForRestrictedRole(clubId, userId, teamId ?? null)||await programExerciseAccess(clubId,userId,role,req.body.programSessionId,teamId??null);
    if (!hasTeamAccess) {
      res.status(403).json({ error: "Puoi creare stazioni solo sulle annate assegnate" });
      return;
    }
  }
  let normalizedSourceExerciseId: number | null = null;
  if (sourceExerciseId !== undefined && sourceExerciseId !== null) {
    const sourceId = Number(sourceExerciseId);
    if (!Number.isFinite(sourceId)) {
      res.status(400).json({ error: "sourceExerciseId non valido" });
      return;
    }
    const [source] = await db
      .select()
      .from(exercisesTable)
      .where(and(eq(exercisesTable.id, sourceId), eq(exercisesTable.clubId, clubId)));
    if (!source) {
      res.status(404).json({ error: "Stazione origine non trovata" });
      return;
    }
    normalizedSourceExerciseId = source.sourceExerciseId ?? source.id;
  }
  const exerciseValues = {
    clubId, title, category: category ?? null, description: description ?? null,
    durationMinutes: durationMinutes ?? null, playersRequired: playersRequired ?? null, equipment: typeof statoLavagnaJson === "string" ? mergeBoardMaterials(equipment, statoLavagnaJson) || null : equipment ?? null,
    // Legacy (deprecated) — scritti solo se presenti nel body per retrocompatibilità client precedenti
    drawingData: drawingData ?? null,
    drawingElementsJson: drawingElementsJson ?? null,
    // Fonte primaria
    statoLavagnaJson: statoLavagnaJson ?? null,
    immagineAnteprima: immagineAnteprima ?? null,
    voiceNoteData: voiceNoteData ?? null,
    videoNoteData: videoNoteData ?? null,
    caricaRosaIntera: caricaRosaIntera ?? false,
    scegliGiocatori: scegliGiocatori ?? false,
    selectedPlayerIdsJson: selectedPlayerIdsJson ?? null,
    isDraft: isDraft ?? false,
    teamId: teamId ?? null,
    trainingDay: trainingDay ?? null,
    trainingSession: trainingSession ?? null,
    principio: principio ?? null,
    trainingPhase: trainingPhase ?? null,
    createdByUserId: userId,
    sourceExerciseId: normalizedSourceExerciseId,
  };
  const allocation = req.body.stationAllocation;
  if (allocation !== undefined) {
    const sessionId = Number(req.body.programSessionId);
    const phase = trainingPhase as RotationPhase;
    if (!allocation || typeof allocation.version !== "string" || !Array.isArray(allocation.groups) ||
        !allocation.groups.length || allocation.groups.length > 100 || !allocation.groups.every(Number.isSafeInteger) ||
        new Set(allocation.groups).size !== allocation.groups.length || !TRAINING_ROTATION_PHASES.includes(phase) ||
        !Number.isSafeInteger(sessionId) || sessionId < 1) {
      res.status(400).json({ error: "Conferma una proposta valida per questa stazione." });
      return;
    }
    if (!await canChangeSessionLinks(sessionId, clubId, userId, normalizeSessionRole(role))) {
      res.status(403).json({ error: "Seduta non modificabile" });
      return;
    }
    await ensureSessionPlans();
    await ensureParentTrainingAvailabilityTable();
    await ensureTrainingTrials();
    const exercise = await db.transaction(async tx => {
      const [session] = await tx.select().from(trainingSessionsTable)
        .where(and(eq(trainingSessionsTable.id, sessionId), eq(trainingSessionsTable.clubId, clubId))).for("update");
      if (!session?.teamId || session.sessionKind === "tipo" || ["cancelled", "canceled"].includes(session.status)) return null;
      const plan = await readSessionPlan(sessionId, clubId, tx);
      const exercises = await planningExercises(sessionId, clubId, tx);
      const eligibility = await readSessionEligibility(clubId, session, tx);
      if (planningVersion(plan, eligibility.blockedPlayerIds, exercises) !== allocation.version) return null;
      const players = await tx.select({ id: playersTable.id, teamId: playersTable.teamId, notes: playersTable.notes, status: playersTable.status })
        .from(playersTable).where(eq(playersTable.clubId, clubId));
      const availableIds = [...rosterMembers(players, sessionTeamIds(session.teamId, session.notes)).map(player => player.id),
        ...eligibility.guestPlayerIds].filter(id => !eligibility.blockedPlayerIds.includes(id));
      const rotations = resolvedStationRotations(plan, exercises, eligibility.blockedPlayerIds);
      const proposal = stationAllocationProposal(rotations, phase, availableIds);
      const groups = (allocation.groups as number[]).map(index => proposal?.groups[index]);
      if (!groups.every(group => group && (group.confirmedAt === undefined || group.moveFrom !== undefined))) return null;
      const confirmed = groups.filter(group => group !== undefined);
      const selected = confirmed.flatMap(group => group.playerIds);
      const ids = new Set(selected);
      if (JSON.stringify(selected) !== selectedPlayerIdsJson || boardPlayerIds(statoLavagnaJson).some(id => !ids.has(id))) return null;

      const [created] = await tx.insert(exercisesTable).values(exerciseValues).returning();
      const [last] = await tx.select({ order: trainingSessionExercisesTable.order }).from(trainingSessionExercisesTable)
        .where(eq(trainingSessionExercisesTable.trainingSessionId, sessionId)).orderBy(desc(trainingSessionExercisesTable.order)).limit(1);
      const [link] = await tx.insert(trainingSessionExercisesTable).values({
        trainingSessionId: sessionId, exerciseId: created.id, order: (last?.order ?? 0) + 1, notes: allocation.notes ?? null,
      }).returning();
      const movedFrom = confirmed.find(group => group.moveFrom !== undefined)?.moveFrom;
      const existingTurns = rotations[phase] ?? [];
      const previous = movedFrom === undefined ? undefined : firstStationAssignment(rotations, movedFrom);
      const turns = previous ? assignStationPlayers(existingTurns, previous.linkId, previous.playerIds.filter(id => !ids.has(id))) : existingTurns;
      const allExercises = [...exercises, {
        id: link.id, duration: created.durationMinutes, description: created.description, title: created.title,
        phase, playerIdsJson: created.selectedPlayerIdsJson,
      }];
      const activities = planningActivities(allExercises);
      const nextRotations = reconcileStationOrganization({ ...rotations, [phase]: turns }, activities);
      const assignment = firstStationAssignment(nextRotations, link.id)!;
      assignment.confirmedGroups = confirmed.map(group => group.playerIds);
      const next = { ...plan, rotations: nextRotations, timings: rotationTimings(allExercises, nextRotations), stationSources: stationSources(activities) };
      await tx.execute(sql`INSERT INTO training_session_plans(session_id,club_id,plan) VALUES(${sessionId},${clubId},${JSON.stringify(next)}::jsonb)
        ON CONFLICT(session_id) DO UPDATE SET plan=EXCLUDED.plan,updated_at=now() WHERE training_session_plans.club_id=${clubId}`);
      return created;
    });
    if (!exercise) {
      res.status(409).json({ error: "La seduta, l’appello o i gruppi sono cambiati. Riapri la proposta prima di salvare." });
      return;
    }
    res.status(201).json(await enrichExercise(exercise, { clubId, userId, role }));
    return;
  }
  const [exercise] = await db.insert(exercisesTable).values(exerciseValues).returning();
  res.status(201).json(await enrichExercise(exercise, { clubId, userId, role }));
});

router.patch("/exercises/:id", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const {
    title, category, description, durationMinutes, playersRequired, equipment,
    // Legacy (deprecated)
    drawingData, drawingElementsJson,
    // Fonte primaria
    statoLavagnaJson,
    immagineAnteprima,
    voiceNoteData, videoNoteData, caricaRosaIntera, scegliGiocatori, selectedPlayerIdsJson, isDraft, teamId, trainingDay, trainingSession, principio, trainingPhase, sourceExerciseId,
  } = req.body;
  const [existing] = await db
    .select()
    .from(exercisesTable)
    .where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId)));
  if (!existing) { res.status(404).json({ error: "Exercise not found" }); return; }
  const canManage = await canManageExercise(existing, clubId, userId, role)||await programExerciseAccess(clubId,userId,role,req.body.programSessionId,existing.teamId,existing.id);
  if (!canManage) {
    res.status(403).json({ error: "Puoi modificare solo le tue stazioni" });
    return;
  }
  if (STAFF_RESTRICTED_ROLES.includes(role)) {
    const requestedTeamId = teamId !== undefined ? (teamId ?? null) : (existing.teamId ?? null);
    const hasTeamAccess = await canAccessTeamForRestrictedRole(clubId, userId, requestedTeamId)||await programExerciseAccess(clubId,userId,role,req.body.programSessionId,requestedTeamId,existing.id);
    if (!hasTeamAccess) {
      res.status(403).json({ error: "Puoi modificare solo stazioni delle annate assegnate" });
      return;
    }
  }
  const updates: Record<string, unknown> = {};
  if (title !== undefined) updates.title = title;
  if (category !== undefined) updates.category = category;
  if (description !== undefined) updates.description = description;
  if (durationMinutes !== undefined) updates.durationMinutes = durationMinutes;
  if (playersRequired !== undefined) updates.playersRequired = playersRequired;
  if (equipment !== undefined) updates.equipment = equipment;
  // Legacy (deprecated) — aggiornati solo se presenti per retrocompatibilità
  if (drawingData !== undefined) updates.drawingData = drawingData;
  if (drawingElementsJson !== undefined) updates.drawingElementsJson = drawingElementsJson;
  // Fonte primaria
  if (statoLavagnaJson !== undefined) updates.statoLavagnaJson = statoLavagnaJson;
  if (immagineAnteprima !== undefined) updates.immagineAnteprima = immagineAnteprima;
  if (voiceNoteData !== undefined) updates.voiceNoteData = voiceNoteData;
  if (videoNoteData !== undefined) updates.videoNoteData = videoNoteData;
  if (caricaRosaIntera !== undefined) updates.caricaRosaIntera = caricaRosaIntera;
  if (scegliGiocatori !== undefined) updates.scegliGiocatori = scegliGiocatori;
  if (selectedPlayerIdsJson !== undefined) updates.selectedPlayerIdsJson = selectedPlayerIdsJson;
  if (isDraft !== undefined) updates.isDraft = isDraft;
  if (teamId !== undefined) updates.teamId = teamId;
  if (trainingDay !== undefined) updates.trainingDay = trainingDay;
  if (trainingSession !== undefined) updates.trainingSession = trainingSession;
  if (principio !== undefined) updates.principio = principio;
  if (trainingPhase !== undefined) updates.trainingPhase = trainingPhase;
  if (sourceExerciseId !== undefined) updates.sourceExerciseId = sourceExerciseId;
  let allowedBoardGuests: number[] = [];
  const boardIds = typeof statoLavagnaJson === "string" ? boardPlayerIds(statoLavagnaJson) : [];
  if (boardIds.length && selectedPlayerIdsJson === undefined) {
    const guests = await db.select({ id: playersTable.id }).from(playersTable).where(and(
      eq(playersTable.clubId, clubId), eq(playersTable.status, TRAINING_TRIAL_STATUS), inArray(playersTable.id, boardIds),
    ));
    if (guests.length) {
      const sessionId = Number(req.body.programSessionId);
      const links = await db.select({ session: trainingSessionsTable }).from(trainingSessionExercisesTable)
        .innerJoin(trainingSessionsTable, eq(trainingSessionsTable.id, trainingSessionExercisesTable.trainingSessionId))
        .where(and(eq(trainingSessionExercisesTable.exerciseId, id), eq(trainingSessionsTable.clubId, clubId),
          Number.isSafeInteger(sessionId) && sessionId > 0 ? eq(trainingSessionsTable.id, sessionId) : undefined)).limit(2);
      const session = links.length === 1 ? links[0].session : null;
      if (session && await canChangeSessionLinks(session.id, clubId, userId, normalizeSessionRole(role))) {
        const eligibility = await readSessionEligibility(clubId, session);
        allowedBoardGuests = eligibility.guestPlayerIds.filter(id => !eligibility.blockedPlayerIds.includes(id));
      }
      if (guests.some(guest => !allowedBoardGuests.includes(guest.id))) {
        res.status(400).json({ error: "Uno degli ospiti in prova non è disponibile per questa seduta." });
        return;
      }
    }
  }
  const syncBoardPlayers = typeof statoLavagnaJson === "string" && selectedPlayerIdsJson === undefined &&
    (boardIds.length > 0 || boardPlayerIds(existing.statoLavagnaJson).length > 0);
  const hasProgramAccess = syncBoardPlayers &&
    await programExerciseAccess(clubId, userId, role, req.body.programSessionId, existing.teamId, existing.id);
  // A direct board save has no equipment field. Merge with the current row under lock.
  const [exercise] = typeof statoLavagnaJson === "string"
    ? await db.transaction(async tx => {
      const [current] = await tx.select({ equipment: exercisesTable.equipment }).from(exercisesTable)
        .where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId))).for("update");
      if (!current) return [];
      updates.equipment = mergeBoardMaterials(equipment !== undefined ? equipment : current.equipment, statoLavagnaJson) || null;
      if (syncBoardPlayers) {
        const candidates=await tx.select({id:playersTable.id,teamId:playersTable.teamId,notes:playersTable.notes,status:playersTable.status}).from(playersTable).where(eq(playersTable.clubId,clubId));
        let teamIds=existing.teamId?[existing.teamId]:[];
        if (hasProgramAccess) {
          const [session]=await tx.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,clubId),eq(trainingSessionsTable.id,Number(req.body.programSessionId))));
          if(session)teamIds=sessionTeamIds(session.teamId,session.notes);
        }
        const regular = (teamIds.length ? rosterMembers(candidates, teamIds) : candidates).filter(player => player.status !== TRAINING_TRIAL_STATUS && !isArchivedPlayer(player));
        const allowed = new Set([...regular.map(player => player.id), ...allowedBoardGuests]);
        const ids = boardIds.filter(id => allowed.has(id));
        updates.selectedPlayerIdsJson=JSON.stringify(ids);updates.playersRequired=ids.length;updates.scegliGiocatori=true;updates.caricaRosaIntera=false;
      }
      return tx.update(exercisesTable).set(updates).where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId))).returning();
    })
    : await db.update(exercisesTable).set(updates).where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId))).returning();
  if (!exercise) { res.status(404).json({ error: "Exercise not found" }); return; }
  res.json(await enrichExercise(exercise, { clubId, userId, role }));
});

router.delete("/exercises/:id", requireAuth, async (req, res): Promise<void> => {
  const { clubId, userId, role } = req.session as { clubId: number; userId: number; role: string };
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [existing] = await db
    .select()
    .from(exercisesTable)
    .where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId)));
  if (!existing) { res.status(404).json({ error: "Exercise not found" }); return; }
  const canManage = await canManageExercise(existing, clubId, userId, role);
  if (!canManage) {
    res.status(403).json({ error: "Puoi eliminare solo le tue stazioni" });
    return;
  }
  const [exercise] = await db.delete(exercisesTable)
    .where(and(eq(exercisesTable.id, id), eq(exercisesTable.clubId, clubId))).returning();
  if (!exercise) { res.status(404).json({ error: "Exercise not found" }); return; }
  res.sendStatus(204);
});

// ── Training Guidelines Board ─────────────────────────────────────────────

router.get("/training-guidelines", requireAuth, async (req, res): Promise<void> => {
  const rows = await db.select().from(trainingGuidelinesTable)
    .where(eq(trainingGuidelinesTable.clubId, req.session.clubId!))
    .orderBy(asc(trainingGuidelinesTable.sortOrder), asc(trainingGuidelinesTable.createdAt));
  // For each guideline, optionally attach the linked exercise title
  const enriched = await Promise.all(rows.map(async (g) => {
    if (!g.linkedExerciseId) return { ...g, linkedExercise: null };
    const [ex] = await db.select({ id: exercisesTable.id, title: exercisesTable.title })
      .from(exercisesTable).where(eq(exercisesTable.id, g.linkedExerciseId));
    return { ...g, linkedExercise: ex ?? null };
  }));
  res.json(enriched);
});

router.post("/training-guidelines", requireAuth, async (req, res): Promise<void> => {
  if (req.session.role !== "technical_director") {
    res.status(403).json({ error: "Solo il Direttore Tecnico può gestire le linee guida" }); return;
  }
  const { title, content, category, linkedExerciseId, sortOrder } = req.body;
  if (!title || !content) { res.status(400).json({ error: "title e content obbligatori" }); return; }
  const [row] = await db.insert(trainingGuidelinesTable).values({
    clubId: req.session.clubId!, title, content,
    category: category ?? "general",
    linkedExerciseId: linkedExerciseId ? Number(linkedExerciseId) : null,
    sortOrder: sortOrder ?? 0,
    createdByUserId: req.session.userId,
  }).returning();
  res.status(201).json(row);
});

router.patch("/training-guidelines/:id", requireAuth, async (req, res): Promise<void> => {
  if (req.session.role !== "technical_director") {
    res.status(403).json({ error: "Solo il Direttore Tecnico può gestire le linee guida" }); return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "id non valido" }); return; }
  const { title, content, category, linkedExerciseId, sortOrder } = req.body;
  const updates: Record<string, unknown> = {};
  if (title !== undefined) updates.title = title;
  if (content !== undefined) updates.content = content;
  if (category !== undefined) updates.category = category;
  if (linkedExerciseId !== undefined) updates.linkedExerciseId = linkedExerciseId ? Number(linkedExerciseId) : null;
  if (sortOrder !== undefined) updates.sortOrder = sortOrder;
  const [row] = await db.update(trainingGuidelinesTable).set(updates)
    .where(and(eq(trainingGuidelinesTable.id, id), eq(trainingGuidelinesTable.clubId, req.session.clubId!)))
    .returning();
  if (!row) { res.status(404).json({ error: "Non trovato" }); return; }
  res.json(row);
});

router.delete("/training-guidelines/:id", requireAuth, async (req, res): Promise<void> => {
  if (req.session.role !== "technical_director") {
    res.status(403).json({ error: "Solo il Direttore Tecnico può gestire le linee guida" }); return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "id non valido" }); return; }
  await db.delete(trainingGuidelinesTable)
    .where(and(eq(trainingGuidelinesTable.id, id), eq(trainingGuidelinesTable.clubId, req.session.clubId!)));
  res.sendStatus(204);
});

// ─────────────────────────────────────────────────────────────────────────────

router.get("/training-sessions/:id/exercises", requireAuth, async (req, res): Promise<void> => {
  const sessionId = parseInt(String(req.params.id));
  if (isNaN(sessionId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const clubId=req.session.clubId!,role=normalizeSessionRole(req.session.role),userId=req.session.userId!;
  const [session]=await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,sessionId),eq(trainingSessionsTable.clubId,clubId)));
  if(!session){res.status(403).json({error:"Seduta non accessibile"});return;}
  const sections=await resolveAllowedClubSections(req,undefined);
  if(session.teamId){const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.id,session.teamId),eq(teamsTable.clubId,clubId)));if(!team||(sections&&!sections.includes(team.clubSection))){res.status(403).json({error:"Seduta non accessibile"});return;}}
  if(!isClubWideListRole(role)&&(!STAFF_RESTRICTED_ROLES.includes(role)||!(await canAccessTeamForRestrictedRole(clubId,userId,session.teamId)||await assignedTrainingProgram(clubId,userId,session))||(!session.teamId&&session.createdByUserId!==userId&&!session.sentToUserIds?.includes(userId)&&!await canReadUniversalGuide(req,session)))){res.status(403).json({error:"Seduta non accessibile"});return;}
  const attendance=await readSessionEligibility(clubId,session);
  const sharedEditable=STAFF_RESTRICTED_ROLES.includes(role)&&await assignedTrainingProgram(clubId,userId,session);
  const links = await db.select().from(trainingSessionExercisesTable)
    .where(eq(trainingSessionExercisesTable.trainingSessionId, sessionId));
  const enriched = await Promise.all(links.map(async (l) => {
    const [ex] = await db.select().from(exercisesTable).where(and(eq(exercisesTable.id,l.exerciseId),eq(exercisesTable.clubId,clubId)));
    const exercise=ex?await enrichExercise(attendanceExerciseView(ex,attendance.blockedPlayerIds),{clubId,userId,role}):null;return {...l,exercise:exercise&&sharedEditable?{...exercise,canEdit:true}:exercise};
  }));
  res.json(enriched);
});

async function canChangeSessionLinks(sessionId:number, clubId:number, userId:number, role:string) {
  const [session] = await db.select().from(trainingSessionsTable).where(and(eq(trainingSessionsTable.id,sessionId),eq(trainingSessionsTable.clubId,clubId)));
  if (!session) return false;
  if (role === "technical_director") return session.sessionKind === "tipo" && session.createdByUserId === userId;
  if (STAFF_RESTRICTED_ROLES.includes(role)) return await assignedTrainingProgram(clubId,userId,session) ||
    (await canAccessTeamForRestrictedRole(clubId,userId,session.teamId) && (session.createdByUserId === userId || !!session.teamId && (await getPrimaryCoachTeamIds(clubId,userId)).includes(session.teamId)));
  return EXERCISE_ELEVATED_ROLES.includes(role);
}
router.post("/training-sessions/:id/exercises", requireAuth, async (req, res): Promise<void> => {
  const sessionId = parseInt(String(req.params.id));
  if (isNaN(sessionId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { exerciseId, order, notes } = req.body;
  if (!exerciseId) { res.status(400).json({ error: "exerciseId required" }); return; }
  const clubId=req.session.clubId!, userId=req.session.userId!, role=normalizeSessionRole(req.session.role);
  if (!await canChangeSessionLinks(sessionId,clubId,userId,role)) { res.status(403).json({error:"Seduta non modificabile"}); return; }
  const [exercise] = await db.select().from(exercisesTable).where(and(eq(exercisesTable.id,Number(exerciseId)),eq(exercisesTable.clubId,clubId)));
  if (!exercise || !await canManageExercise(exercise,clubId,userId,role)) { res.status(403).json({error:"Stazione non modificabile"}); return; }
  const [link] = await db.insert(trainingSessionExercisesTable).values({
    trainingSessionId: sessionId, exerciseId: Number(exerciseId), order: order ?? 0, notes: notes ?? null,
  }).returning();
  res.status(201).json(link);
});

router.delete("/training-sessions/:sessionId/exercises/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const sessionId=Number(req.params.sessionId);
  if (!await canChangeSessionLinks(sessionId,req.session.clubId!,req.session.userId!,normalizeSessionRole(req.session.role))) { res.status(403).json({error:"Seduta non modificabile"}); return; }
  await db.delete(trainingSessionExercisesTable).where(and(eq(trainingSessionExercisesTable.id, id),eq(trainingSessionExercisesTable.trainingSessionId,sessionId)));
  res.sendStatus(204);
});

export default router;
