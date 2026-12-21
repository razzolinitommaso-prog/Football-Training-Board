import { ensureFamilyEventStorage, parseEventPrices } from "../lib/family-event-storage";
import { Router, type IRouter } from "express";
import { and, eq, getTableColumns, inArray, ne, or, sql } from "drizzle-orm";
import { db, parentNotificationsTable, parentPlayerRelationsTable, playersTable, teamStaffAssignmentsTable, teamsTable, clubNotificationsTable, clubMembershipsTable, calendarExtraEventsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { clubWideAppointment } from "../lib/calendar-appointment-scope";
import { getAssignedTeamIds, normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { sendParentNotificationEmail } from "../lib/parent-email";
import { ensureAvailabilityWorkflow } from "../lib/availability-workflow";

const router: IRouter = Router();

const CALENDAR_VIEW_ROLES = ["admin", "presidente", "director", "technical_director", "sporting_director", "secretary", "coach", "fitness_coach", "athletic_director"];
const CALENDAR_MANAGE_ROLES = ["admin", "presidente", "director", "technical_director", "secretary"];
const VALID_AUDIENCES = ["all", "staff", "parents", "teams"] as const;

let ensuredCalendarExtraEventColumns = false;

async function ensureCalendarExtraEventColumns() {
  if (ensuredCalendarExtraEventColumns) return;
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS target_audience TEXT NOT NULL DEFAULT 'all'`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS notify_staff INTEGER NOT NULL DEFAULT 1`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS notify_parents INTEGER NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS location_name TEXT`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS location_url TEXT`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS notes TEXT`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS attachment_name TEXT`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS attachment_mime_type TEXT`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS attachment_data TEXT`);
  await db.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS member_ids JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await db.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS target_audience TEXT NOT NULL DEFAULT 'all'`);
  await db.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS target_roles JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await db.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS target_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb`);
  ensuredCalendarExtraEventColumns = true;
}

function normalizeSection(value: unknown): "scuola_calcio" | "settore_giovanile" | "prima_squadra" | null {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "scuola_calcio" || v === "settore_giovanile" || v === "prima_squadra") return v;
  return null;
}

function uniquePositiveIds(values: unknown[]): number[] {
  return Array.from(new Set(values.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));
}

async function resolveStaffRecipients(clubId: number, section: string, teamIds: number[], memberIds: number[]) {
  if (memberIds.length > 0) {
    const rows = await db
      .select({ userId: clubMembershipsTable.userId })
      .from(clubMembershipsTable)
      .where(and(eq(clubMembershipsTable.clubId, clubId), inArray(clubMembershipsTable.userId, memberIds)));
    return rows.map((row) => row.userId);
  }

  if (teamIds.length > 0) {
    const assignmentRows = await db
      .select({ userId: teamStaffAssignmentsTable.userId })
      .from(teamStaffAssignmentsTable)
      .where(and(eq(teamStaffAssignmentsTable.clubId, clubId), inArray(teamStaffAssignmentsTable.teamId, teamIds)));
    const coachRows = await db
      .select({ coachId: teamsTable.coachId })
      .from(teamsTable)
      .where(and(eq(teamsTable.clubId, clubId), inArray(teamsTable.id, teamIds)));
    return uniquePositiveIds([...assignmentRows.map((row) => row.userId), ...coachRows.map((row) => row.coachId)]);
  }

  const staffRows = await db
    .select({ userId: clubMembershipsTable.userId })
    .from(clubMembershipsTable)
    .where(and(eq(clubMembershipsTable.clubId, clubId), sql`${clubMembershipsTable.clubSection} @> ARRAY[${section}]::text[]`));
  return uniquePositiveIds(staffRows.map((row) => row.userId));
}

router.get("/calendar-extra-events", requireAuth, async (req, res): Promise<void> => {
  const role = normalizeSessionRole(req.session.role);
  const { clubId, userId } = req.session;
  if (!clubId || !userId || (!CALENDAR_VIEW_ROLES.includes(role) && role !== "team_manager")) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  if (role === "team_manager") {
    const [membership] = await db.select({ userId: clubMembershipsTable.userId,sections:clubMembershipsTable.clubSection }).from(clubMembershipsTable)
      .where(and(eq(clubMembershipsTable.clubId, clubId), eq(clubMembershipsTable.userId, userId),
        eq(clubMembershipsTable.role, "team_manager"))).limit(1);
    if (!membership) { res.status(403).json({ error: "Membro non autorizzato" }); return; }
    await Promise.all([ensureCalendarExtraEventColumns(), ensureFamilyEventStorage()]);
    const event = calendarExtraEventsTable;
    const assignedTeamIds=await getAssignedTeamIds(userId,clubId);
    const appointments = await db.select({
      id: event.id, title: event.title, dateFrom: event.dateFrom, dateTo: event.dateTo, startTime: event.startTime,
      endTime: event.endTime, frequency: event.frequency, weekdays: event.weekdays, locationName: event.locationName, notes: event.notes,
    }).from(event).where(and(eq(event.clubId, clubId),ne(event.targetAudience,"parents"),or(clubWideAppointment,
      sql`${event.memberIds} @> to_jsonb(ARRAY[${userId}::int])`,
      and(sql`jsonb_array_length(${event.memberIds})=0`,or(
        assignedTeamIds.length?or(...assignedTeamIds.map(id=>sql`${event.teamIds} @> to_jsonb(ARRAY[${id}::int])`)):undefined,
        and(sql`jsonb_array_length(${event.teamIds})=0`,eq(event.targetMode,"all"),membership.sections?.length?inArray(event.section,membership.sections):sql`false`)
      )))));
    res.json(appointments);
    return;
  }
  const section = normalizeSection(req.query.section);
  if (!section) {
    res.status(400).json({ error: "section non valida" });
    return;
  }

  await Promise.all([ensureCalendarExtraEventColumns(), ensureFamilyEventStorage()]);
  const rows = await db
    .select({ ...getTableColumns(calendarExtraEventsTable), clubWide: sql<boolean>`(${clubWideAppointment})` })
    .from(calendarExtraEventsTable)
    .where(and(eq(calendarExtraEventsTable.clubId, clubId), or(
      eq(calendarExtraEventsTable.section, section),
      and(clubWideAppointment, ne(calendarExtraEventsTable.targetAudience, "parents")),
    )));

  if (["coach", "fitness_coach", "athletic_director"].includes(role)) {
    const assignedTeamIds = new Set(await getAssignedTeamIds(userId, clubId));
    const filtered = rows.filter((evt) => {
      if (evt.targetAudience === "parents") return false;
      const row = evt as typeof evt & { memberIds?: unknown };
      const memberIds = Array.isArray(row.memberIds) ? row.memberIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id)) : [];
      if (memberIds.length > 0) return memberIds.includes(req.session.userId!) || evt.createdByUserId === req.session.userId;
      if (evt.targetMode === "all") return true;
      const teamIds = Array.isArray(evt.teamIds) ? evt.teamIds : [];
      return teamIds.some((id: number) => assignedTeamIds.has(Number(id)));
    });
    res.json(filtered);
    return;
  }

  const filteredRows = rows.filter((evt) => {
    const row = evt as typeof evt & { memberIds?: unknown };
    const memberIds = Array.isArray(row.memberIds) ? row.memberIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id)) : [];
    if (memberIds.length === 0) return true;
    return memberIds.includes(req.session.userId!) || evt.createdByUserId === req.session.userId;
  });
  if (!CALENDAR_MANAGE_ROLES.includes(role) || !filteredRows.length) { res.json(filteredRows); return; }
  const allowedSections = await resolveAllowedClubSections(req, undefined);
  const readable = filteredRows.filter(event => !allowedSections || allowedSections.includes(event.section));
  if (!readable.length) { res.json(filteredRows); return; }
  const replies = await db.execute<{ eventId:number; playerId:number; player:string; attending:boolean; counts:Record<string,number> }>(sql`
    SELECT r.event_id AS "eventId", r.player_id AS "playerId", concat(p.last_name, ' ', p.first_name) AS player, r.attending, r.counts
    FROM calendar_event_family_replies r JOIN players p ON p.id=r.player_id AND p.club_id=r.club_id
    WHERE r.club_id=${clubId} AND r.event_id IN (${sql.join(readable.map(event => sql`${event.id}`), sql`,`)})
  `);
  await ensureAvailabilityWorkflow();
  const memberReplies=await db.execute<{eventId:number;occurrence:string;member:string;status:string;reason:string|null}>(sql`
    SELECT e.id AS "eventId",a.event_key AS occurrence,concat(u.last_name,' ',u.first_name) AS member,a.status,a.reason
    FROM calendar_extra_events e JOIN member_event_availability a ON a.club_id=e.club_id
      AND (a.event_key='event:'||e.id OR a.event_key LIKE 'event:'||e.id||':%')
    JOIN users u ON u.id=a.user_id WHERE e.club_id=${clubId} AND e.id IN (${sql.join(readable.map(event=>sql`${event.id}`),sql`,`)})
    ORDER BY a.event_key,member`);
  res.json(filteredRows.map(event => ({ ...event, familyReplies: readable.some(item => item.id === event.id) ? replies.rows.filter(reply => reply.eventId === event.id) : undefined,
    memberReplies: readable.some(item=>item.id===event.id)?memberReplies.rows.filter(reply=>reply.eventId===event.id):undefined })));
});

router.post("/calendar-extra-events", requireAuth, async (req, res): Promise<void> => {
  await ensureCalendarExtraEventColumns();
  await ensureFamilyEventStorage();
  const role = normalizeSessionRole(req.session.role);
  if (!CALENDAR_MANAGE_ROLES.includes(role)) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }

  const section = normalizeSection(req.body?.section);
  const category = String(req.body?.category ?? "").trim();
  const title = String(req.body?.title ?? "").trim();
  const dateFrom = String(req.body?.dateFrom ?? "").trim();
  const dateTo = String(req.body?.dateTo ?? "").trim();
  const startTime = String(req.body?.startTime ?? "").trim();
  const endTime = String(req.body?.endTime ?? "").trim();
  const frequency = String(req.body?.frequency ?? "everyday").trim();
  const targetMode = String(req.body?.targetMode ?? "all").trim();
  const targetAudience = String(req.body?.targetAudience ?? "all").trim();
  const notifyStaff = req.body?.notifyStaff !== false;
  const notifyParents = req.body?.notifyParents === true || targetAudience === "all" || targetAudience === "parents";
  const locationName = String(req.body?.locationName ?? "").trim();
  const locationUrl = String(req.body?.locationUrl ?? "").trim();
  const notes = String(req.body?.notes ?? "").trim();
  const familyPrices = parseEventPrices(req.body?.familyPrices);
  const familyReplyDeadline = req.body?.familyReplyDeadline || null;
  const requiresAvailability=req.body?.requiresAvailability===true||Boolean(familyReplyDeadline);
  if (familyReplyDeadline !== null && (typeof familyReplyDeadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(familyReplyDeadline) || !Number.isFinite(Date.parse(familyReplyDeadline)) || new Date(familyReplyDeadline).toISOString().slice(0,10) !== familyReplyDeadline || familyReplyDeadline > dateFrom)) {
    res.status(400).json({ error: "Indica una scadenza valida, entro il giorno di inizio dell’evento." }); return;
  }
  if (!familyPrices) { res.status(400).json({ error: "Tariffe evento non valide." }); return; }
  const attachment = typeof req.body?.attachment === "object" && req.body.attachment !== null ? req.body.attachment : null;
  const attachmentName = String(attachment?.name ?? "").trim();
  const attachmentMimeType = String(attachment?.mimeType ?? "").trim();
  const attachmentData = String(attachment?.data ?? "").trim();
  const weekdaysRaw = Array.isArray(req.body?.weekdays) ? req.body.weekdays : [];
  const teamIdsRaw = Array.isArray(req.body?.teamIds) ? req.body.teamIds : [];
  const playerIdsRaw = Array.isArray(req.body?.playerIds) ? req.body.playerIds : [];
  const memberIdsRaw = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];

  if (!section || !category || !title || !dateFrom || !dateTo || !startTime || !endTime) {
    res.status(400).json({ error: "Campi obbligatori mancanti" });
    return;
  }
  if (!["everyday", "selected_days"].includes(frequency)) {
    res.status(400).json({ error: "frequency non valida" });
    return;
  }
  if (!["all", "selected"].includes(targetMode)) {
    res.status(400).json({ error: "targetMode non valido" });
    return;
  }
  if (!VALID_AUDIENCES.includes(targetAudience as typeof VALID_AUDIENCES[number])) {
    res.status(400).json({ error: "Destinatari non validi" });
    return;
  }
  const weekdays = weekdaysRaw.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6);
  const teamIds = uniquePositiveIds(teamIdsRaw);
  const playerIds = uniquePositiveIds(playerIdsRaw);
  const memberIds = uniquePositiveIds(memberIdsRaw);
  if (frequency === "selected_days" && weekdays.length === 0) {
    res.status(400).json({ error: "Seleziona almeno un giorno della settimana" });
    return;
  }

  if (memberIds.length > 0) {
    const members = await db
      .select({ userId: clubMembershipsTable.userId })
      .from(clubMembershipsTable)
      .where(and(eq(clubMembershipsTable.clubId, req.session.clubId!), inArray(clubMembershipsTable.userId, memberIds)));
    if (members.length !== memberIds.length) {
      res.status(400).json({ error: "Alcuni membri selezionati non sono validi" });
      return;
    }
  }
  if (targetMode === "selected" && teamIds.length === 0) {
    res.status(400).json({ error: "Seleziona almeno un'annata" });
    return;
  }
  if (attachmentData && (!attachmentName || !attachmentMimeType)) {
    res.status(400).json({ error: "Allegato non valido" });
    return;
  }
  if (attachmentData && attachmentData.length > 7_000_000) {
    res.status(400).json({ error: "Allegato troppo grande. Usa un file entro 5 MB." });
    return;
  }

  if (teamIds.length > 0) {
    const teams = await db
      .select({ id: teamsTable.id })
      .from(teamsTable)
      .where(and(eq(teamsTable.clubId, req.session.clubId!), eq(teamsTable.clubSection, section), inArray(teamsTable.id, teamIds)));
    if (teams.length !== teamIds.length) {
      res.status(400).json({ error: "Alcune annate selezionate non sono valide per la sezione" });
      return;
    }
  }

  const [created] = await db
    .insert(calendarExtraEventsTable)
    .values({
      clubId: req.session.clubId!,
      createdByUserId: req.session.userId ?? null,
      section,
      category,
      title,
      dateFrom,
      dateTo,
      startTime,
      endTime,
      frequency,
      weekdays,
      targetMode,
      targetAudience,
      notifyStaff: notifyStaff ? 1 : 0,
      notifyParents: (notifyParents||(requiresAvailability&&targetAudience!=="staff")) ? 1 : 0,
      locationName: locationName || null,
      locationUrl: locationUrl || null,
      notes: notes || null,
      familyPrices: category === "cena" ? familyPrices : null,
      familyReplyDeadline,
      requiresAvailability:requiresAvailability?1:0,
      attachmentName: attachmentData ? attachmentName : null,
      attachmentMimeType: attachmentData ? attachmentMimeType : null,
      attachmentData: attachmentData || null,
      memberIds,
      teamIds,
      playerIds,
    } as any)
    .returning();

  const when = dateFrom === dateTo ? `${dateFrom} ${startTime}-${endTime}` : `${dateFrom} - ${dateTo} ${startTime}-${endTime}`;
  const message = [
    `${title}`,
    when,
    locationName ? `Luogo: ${locationName}` : "",
    locationUrl ? `Mappe: ${locationUrl}` : "",
    notes,
    attachmentData ? `Allegato: ${attachmentName}` : "",
    requiresAvailability ? `Risposta obbligatoria: indica se sei disponibile o non disponibile${familyReplyDeadline?` entro il ${familyReplyDeadline.split("-").reverse().join("/")}`:" prima dell’evento"}.` : "",
  ].filter(Boolean).join("\n");

  if ((notifyStaff||requiresAvailability) && targetAudience !== "parents") {
    const recipientTeamIds = targetMode === "selected" ? teamIds : [];
    const targetUserIds = requiresAvailability&&!memberIds.length&&!teamIds.length&&!playerIds.length&&targetMode==="all"&&["evento_generico","riunione","evento_societario"].includes(category)
      ? uniquePositiveIds((await db.select({userId:clubMembershipsTable.userId}).from(clubMembershipsTable).where(and(eq(clubMembershipsTable.clubId,req.session.clubId!),ne(clubMembershipsTable.role,"parent")))).map(row=>row.userId))
      : await resolveStaffRecipients(req.session.clubId!, section, recipientTeamIds, memberIds);
    await db.insert(clubNotificationsTable).values({
      clubId: req.session.clubId!,
      title: `Calendario: ${title}`,
      message,
      type: requiresAvailability ? "availability" : targetAudience === "staff" ? "staff_calendar" : "calendar",
      targetAudience: "staff",
      targetRoles: targetUserIds.length > 0 ? [] : ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"],
      targetUserIds,
      createdByUserId: req.session.userId ?? null,
    } as any);
  }

  if (notifyParents || (requiresAvailability&&targetAudience!=="staff")) {
    const playerConditions = [eq(playersTable.clubId, req.session.clubId!)];
    if (playerIds.length > 0) {
      playerConditions.push(inArray(playersTable.id, playerIds) as any);
    } else if (teamIds.length > 0) {
      playerConditions.push(inArray(playersTable.teamId, teamIds) as any);
    } else if(!requiresAvailability||!["evento_generico","riunione","evento_societario"].includes(category)||memberIds.length||targetMode!=="all") {
      const teams = await db
        .select({ id: teamsTable.id })
        .from(teamsTable)
        .where(and(eq(teamsTable.clubId, req.session.clubId!), eq(teamsTable.clubSection, section)));
      const sectionTeamIds = teams.map((team) => team.id);
      if (sectionTeamIds.length > 0) playerConditions.push(inArray(playersTable.teamId, sectionTeamIds) as any);
    }

    const parentRows = await db
      .select({ parentUserId: parentPlayerRelationsTable.parentUserId, playerId: parentPlayerRelationsTable.playerId })
      .from(parentPlayerRelationsTable)
      .innerJoin(playersTable, eq(parentPlayerRelationsTable.playerId, playersTable.id))
      .where(and(...playerConditions));

    const uniqueParentIds = Array.from(new Set(parentRows.map((row) => row.parentUserId).filter((id) => Number(id) > 0)));
    if (uniqueParentIds.length > 0) {
      await db.insert(parentNotificationsTable).values(
        uniqueParentIds.map((parentUserId) => ({
          parentUserId,
          clubId: req.session.clubId!,
          type: "calendar",
          title: `Calendario: ${title}`,
          message,
        })),
      );
      for (const parentUserId of uniqueParentIds) {
        const firstPlayer = parentRows.find((row) => row.parentUserId === parentUserId)?.playerId ?? null;
        await sendParentNotificationEmail({
          parentUserId,
          playerId: firstPlayer,
          clubId: req.session.clubId!,
          title: `Calendario: ${title}`,
          message,
        });
      }
    }
  }

  if(requiresAvailability&&targetAudience!=="staff") {
    await ensureAvailabilityWorkflow();
    await db.execute(sql`INSERT INTO availability_family_notices(club_id,player_id,dedupe_key,title,message)
      SELECT e.club_id,p.id,'event-required:'||e.id,'Risposta obbligatoria all’evento',${message}
      FROM calendar_extra_events e JOIN players p ON p.club_id=e.club_id
      WHERE e.id=${created.id} AND e.club_id=${req.session.clubId!} AND p.status IN ('active','pending')
        AND CASE WHEN jsonb_array_length(e.player_ids)>0 THEN e.player_ids @> to_jsonb(ARRAY[p.id])
          WHEN jsonb_array_length(e.team_ids)>0 THEN e.team_ids @> to_jsonb(ARRAY[p.team_id])
          ELSE jsonb_array_length(e.member_ids)=0 AND e.target_mode='all' AND e.target_audience<>'teams'
            AND (e.section=p.club_section OR e.category IN ('evento_generico','riunione','evento_societario')) END
      ON CONFLICT DO NOTHING`);
  }

  res.status(201).json(created);
});


router.patch("/calendar-extra-events/:id/family", requireAuth, async (req, res): Promise<void> => {
  const role = normalizeSessionRole(req.session.role);
  const clubId = req.session.clubId;
  const id = Number(req.params.id);
  if (!clubId || !CALENDAR_MANAGE_ROLES.includes(role)) { res.sendStatus(403); return; }
  if (!Number.isSafeInteger(id) || id < 1) { res.sendStatus(400); return; }
  await ensureFamilyEventStorage();
  const prices = parseEventPrices(req.body?.familyPrices);
  const deadline = req.body?.familyReplyDeadline || null;
  if (!prices || (deadline !== null && (typeof deadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deadline) ||
      !Number.isFinite(Date.parse(deadline)) || new Date(deadline).toISOString().slice(0,10) !== deadline))) {
    res.status(400).json({ error:"Controlla tariffe e data di scadenza." }); return;
  }
  const allowedSections = await resolveAllowedClubSections(req, undefined);
  const table = calendarExtraEventsTable;
  const [event] = await db.select().from(table).where(and(eq(table.clubId,clubId),eq(table.id,id)));
  if (!event || (allowedSections && !allowedSections.includes(event.section)) ||
    (event.memberIds?.length && event.createdByUserId !== req.session.userId && !event.memberIds.includes(req.session.userId!))) {
    res.sendStatus(404); return;
  }
  if (deadline && deadline > event.dateFrom) {
    res.status(400).json({ error:"La scadenza deve essere entro il giorno dell’evento." }); return;
  }
  const [saved] = await db.update(table).set({ familyReplyDeadline:deadline, requiresAvailability:req.body?.requiresAvailability===true||deadline?1:0, familyPrices:event.category === "cena" ? prices : null })
    .where(and(eq(table.clubId,clubId),eq(table.id,id))).returning({ id:table.id });
  res.json(saved);
});

export default router;
