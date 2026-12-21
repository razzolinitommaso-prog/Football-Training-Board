import { Router, type IRouter } from "express";
import { db, clubsTable, clubMembershipsTable, usersTable, teamStaffAssignmentsTable, teamsTable } from "@workspace/db";
import { eq, and, ilike, SQL, sql, inArray } from "drizzle-orm";
import {
  GetMyClubResponse,
  assignableMemberRoles, operationalMemberRoles,
  UpdateMyClubBody,
  UpdateMyClubResponse,
  ListClubMembersResponse,
  InviteClubMemberBody,
  UpdateClubMemberRoleBody,
  UpdateClubMemberRoleResponse,
  ListClubsResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import bcrypt from "bcryptjs";
import { activationContact, activationScope, activations, ensureAccountActivations, validAccountPassword } from "../lib/account-activation";

const router: IRouter = Router();

const MEMBER_ROLE_ORDER: Record<string, number> = {
  admin: 0,
  presidente: 0,
  director: 1,
  sporting_director: 2,
  technical_director: 3,
  secretary: 4,
  athletic_director: 4,
  coach: 5,
  fitness_coach: 5,
  team_manager: 6,
};

const STAFF_MANAGED_ROLES = new Set([...operationalMemberRoles,"coach", "fitness_coach", "athletic_director", "team_manager"]);

export function canAssignMemberRole(actorRole?: string | null, targetRole?: string | null): boolean {
  const actor = actorRole ?? "";
  const target = targetRole ?? "";
  if (!(assignableMemberRoles as readonly string[]).includes(target)) return false;
  if (actor === "admin" || actor === "presidente") return true;
  if (actor === "director") return (MEMBER_ROLE_ORDER[target] ?? 99) > (MEMBER_ROLE_ORDER[actor] ?? 99);
  if (actor === "technical_director" || actor === "secretary" || actor === "sporting_director") return STAFF_MANAGED_ROLES.has(target);
  return false;
}

async function validManagerTeams(role: string, teamIds: number[] | undefined, sections: string[] | undefined, clubId: number): Promise<boolean> {
  if (role !== "team_manager" || !teamIds?.length) return true;
  const ids = [...new Set(teamIds)];
  if (ids.some(id=>!Number.isInteger(id)||id<=0)) return false;
  const rows = await db.select({id:teamsTable.id, section:teamsTable.clubSection}).from(teamsTable).where(and(eq(teamsTable.clubId,clubId),inArray(teamsTable.id,ids)));
  const allowed = new Set((sections?.length ? sections : ["scuola_calcio"]).map(section=>section.replace(/-/g,"_")));
  return rows.length === ids.length && rows.every(team=>allowed.has(team.section));
}

async function getClubMemberRole(userId: number, clubId: number): Promise<string | null> {
  const [membership] = await db
    .select({ role: clubMembershipsTable.role })
    .from(clubMembershipsTable)
    .where(and(eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.clubId, clubId)));
  return membership?.role ?? null;
}

function normalizeClubExactName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

router.get("/clubs/public/search", async (req, res): Promise<void> => {
  const name = typeof req.query.name === "string" ? req.query.name.trim() : "";
  if (!name) { res.status(400).json({ error: "name required" }); return; }
  const clubs = await db
    .select({ id: clubsTable.id, name: clubsTable.name, logoUrl: clubsTable.logoUrl, city: clubsTable.city })
    .from(clubsTable)
    .where(ilike(clubsTable.name, `%${name}%`));
  res.json(clubs);
});

router.post("/clubs/public/verify", async (req, res): Promise<void> => {
  const { name, code } = req.body as { name?: string; code?: string };
  if (!name || !code) { res.status(400).json({ error: "name and code required" }); return; }
  const trimmedName = name.trim();
  const trimmedCode = code.trim();
  const requestedName = normalizeClubExactName(trimmedName);
  const candidates = await db
    .select({ id: clubsTable.id, name: clubsTable.name, logoUrl: clubsTable.logoUrl, city: clubsTable.city, accessCode: clubsTable.accessCode })
    .from(clubsTable);
  const clubs = candidates.filter((club) => normalizeClubExactName(club.name) === requestedName);
  if (!clubs || clubs.length === 0) { res.status(404).json({ error: "Club not found" }); return; }
  const club = clubs[0];
  if (club.accessCode && club.accessCode !== trimmedCode) {
    res.status(401).json({ error: "Invalid club code" }); return;
  }
  res.json({ id: club.id, name: club.name, logoUrl: club.logoUrl, city: club.city });
});

router.get("/clubs", requireAuth, async (req, res): Promise<void> => {
  const clubs = await db.select().from(clubsTable);
  res.json(ListClubsResponse.parse(clubs.map(c => ({
    ...c,
    city: c.city ?? null,
    country: c.country ?? null,
    logoUrl: c.logoUrl ?? null,
    foundedYear: c.foundedYear ?? null,
    description: c.description ?? null,
  }))));
});

router.get("/clubs/me", requireAuth, async (req, res): Promise<void> => {
  const [club] = await db.select().from(clubsTable).where(eq(clubsTable.id, req.session.clubId!));
  if (!club) {
    res.status(404).json({ error: "Club not found" });
    return;
  }
  const clubView = club as typeof club & {
    backgroundLogoEnabled?: number | null;
    backgroundLogoMode?: string | null;
    backgroundLogoOpacity?: number | null;
  };
  res.json(GetMyClubResponse.parse({
    ...club,
    city: club.city ?? null,
    country: club.country ?? null,
    logoUrl: club.logoUrl ?? null,
    primaryColor: club.primaryColor ?? null,
    secondaryColor: club.secondaryColor ?? null,
    backgroundLogoEnabled: clubView.backgroundLogoEnabled ?? 1,
    backgroundLogoMode: clubView.backgroundLogoMode ?? "large",
    backgroundLogoOpacity: clubView.backgroundLogoOpacity ?? 8,
    foundedYear: club.foundedYear ?? null,
    description: club.description ?? null,
  }));
});

router.get("/clubs/me/credentials", requireAuth, async (req, res): Promise<void> => {
  const allowedRoles = ["admin", "secretary", "sporting_director", "director", "technical_director"];
  if (!allowedRoles.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato" }); return;
  }
  const [club] = await db
    .select({ name: clubsTable.name, accessCode: clubsTable.accessCode, parentCode: clubsTable.parentCode })
    .from(clubsTable).where(eq(clubsTable.id, req.session.clubId!));
  if (!club) { res.status(404).json({ error: "Club non trovato" }); return; }
  res.json(club);
});

router.patch("/clubs/me", requireAuth, async (req, res): Promise<void> => {
  const parsed = UpdateMyClubBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const updateData: Record<string, unknown> = {};
  const patch = parsed.data as typeof parsed.data & {
    backgroundLogoEnabled?: number | null;
    backgroundLogoMode?: string | null;
    backgroundLogoOpacity?: number | null;
  };
  if (patch.name !== undefined) updateData.name = patch.name;
  if (patch.city !== undefined) updateData.city = patch.city;
  if (patch.country !== undefined) updateData.country = patch.country;
  if (patch.logoUrl !== undefined) updateData.logoUrl = patch.logoUrl;
  if (patch.primaryColor !== undefined) updateData.primaryColor = patch.primaryColor;
  if (patch.secondaryColor !== undefined) updateData.secondaryColor = patch.secondaryColor;
  if (patch.backgroundLogoEnabled !== undefined) updateData.backgroundLogoEnabled = patch.backgroundLogoEnabled;
  if (patch.backgroundLogoMode !== undefined) updateData.backgroundLogoMode = patch.backgroundLogoMode;
  if (patch.backgroundLogoOpacity !== undefined) updateData.backgroundLogoOpacity = patch.backgroundLogoOpacity;
  if (patch.foundedYear !== undefined) updateData.foundedYear = patch.foundedYear;
  if (patch.description !== undefined) updateData.description = patch.description;

  const [club] = await db
    .update(clubsTable)
    .set(updateData)
    .where(eq(clubsTable.id, req.session.clubId!))
    .returning();

  const savedClub = club as typeof club & {
    backgroundLogoEnabled?: number | null;
    backgroundLogoMode?: string | null;
    backgroundLogoOpacity?: number | null;
  };
  res.json(UpdateMyClubResponse.parse({
    ...club,
    city: club.city ?? null,
    country: club.country ?? null,
    logoUrl: club.logoUrl ?? null,
    primaryColor: club.primaryColor ?? null,
    secondaryColor: club.secondaryColor ?? null,
    backgroundLogoEnabled: savedClub.backgroundLogoEnabled ?? 1,
    backgroundLogoMode: savedClub.backgroundLogoMode ?? "large",
    backgroundLogoOpacity: savedClub.backgroundLogoOpacity ?? 8,
    foundedYear: club.foundedYear ?? null,
    description: club.description ?? null,
  }));
});

router.get("/clubs/me/members", requireAuth, async (req, res): Promise<void> => {
  const section = typeof req.query.section === "string" ? req.query.section : undefined;
  let membersWhere: SQL = eq(clubMembershipsTable.clubId, req.session.clubId!);
  if (section) {
    membersWhere = and(
      eq(clubMembershipsTable.clubId, req.session.clubId!),
      sql`${clubMembershipsTable.clubSection} @> ARRAY[${section}]::text[]`
    )!;
  }

  const members = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      role: clubMembershipsTable.role,
      joinedAt: clubMembershipsTable.joinedAt,
      clubSection: clubMembershipsTable.clubSection,
      staffRole: clubMembershipsTable.staffRole,
      registered: clubMembershipsTable.registered,
      registrationNumber: clubMembershipsTable.registrationNumber,
      phone: clubMembershipsTable.phone,
      licenseType: clubMembershipsTable.licenseType,
      specialization: clubMembershipsTable.specialization,
      degreeScienzeMoto: clubMembershipsTable.degreeScienzeMoto,
      degreeScienzeMotoType: clubMembershipsTable.degreeScienzeMotoType,
    })
    .from(clubMembershipsTable)
    .innerJoin(usersTable, eq(clubMembershipsTable.userId, usersTable.id))
    .where(membersWhere);

  const assignments = await db
    .select({
      userId: teamStaffAssignmentsTable.userId,
      id: teamStaffAssignmentsTable.id,
      teamId: teamStaffAssignmentsTable.teamId,
      teamName: teamsTable.name,
    })
    .from(teamStaffAssignmentsTable)
    .innerJoin(teamsTable, eq(teamStaffAssignmentsTable.teamId, teamsTable.id))
    .where(eq(teamStaffAssignmentsTable.clubId, req.session.clubId!));

  await ensureAccountActivations();
  const invites = await db.select({ subjectId: activations.subjectId, status: activations.status, channel: activations.channel, usedAt: activations.usedAt })
    .from(activations).where(and(eq(activations.kind, "staff"), eq(activations.clubId, req.session.clubId!)));
  const invitesByUser = new Map(invites.map(invite => [invite.subjectId, invite]));
  const membersWithAssignments = members.map(m => ({
    activationStatus: invitesByUser.get(m.id)?.usedAt ? "active" : invitesByUser.get(m.id)?.status ?? null,
    activationChannel: invitesByUser.get(m.id)?.channel ?? null,
    ...m,
    teamAssignments: assignments.filter(a => a.userId === m.id).map(a => ({ id: a.id, teamId: a.teamId, teamName: a.teamName })),
  }));

  res.json(membersWithAssignments);
});

router.post("/clubs/me/members", requireAuth, async (req, res): Promise<void> => {
  if (req.body?.activationChannel === "email" || req.body?.activationChannel === "sms") {
    res.status(400).json({error:"In questa fase crea il membro con accesso diretto e password iniziale."});
    return;
  }
  const parsed = InviteClubMemberBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { firstName, lastName, password, role, clubSection, staffRole, registered, registrationNumber, phone, licenseType, specialization, degreeScienzeMoto, degreeScienzeMotoType, teamIds } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase();
  const clubId = req.session.clubId!;
  if (!activationContact(email) || !validAccountPassword(password)) {
    res.status(400).json({ error: "Indica un’email valida e una password di almeno 8 caratteri e al massimo 72 byte." });
    return;
  }
  if (!(await validManagerTeams(role,teamIds,clubSection,req.session.clubId!))) { res.status(400).json({ error: "Squadre non valide per società e sezioni selezionate" }); return; }

  if (!canAssignMemberRole(req.session.role, role)) {
    res.status(403).json({ error: "Non puoi creare membri con questo ruolo" });
    return;
  }

  const result = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`member-email:${email}`}))`);
    const matches = await tx.select({ id: usersTable.id, email: usersTable.email }).from(usersTable)
      .where(eq(sql`lower(${usersTable.email})`, email));
    if (matches.length) return null;
    const passwordHash = await bcrypt.hash(password, 12);
    const [newUser] = await tx.insert(usersTable).values({ email, firstName, lastName, passwordHash }).returning();
    const userId = newUser.id;
    await tx.insert(clubMembershipsTable).values({
      userId, clubId, role, clubSection: clubSection?.length ? clubSection : ["scuola_calcio"],
      staffRole: staffRole ?? null, registered: registered ?? false, registrationNumber: registrationNumber ?? null,
      phone: phone ?? null, licenseType: licenseType ?? null, specialization: specialization ?? null,
      degreeScienzeMoto: degreeScienzeMoto ?? false, degreeScienzeMotoType: degreeScienzeMotoType ?? null,
    });
    const assignedTeamIds = [...new Set(teamIds?.filter(id => Number.isFinite(id) && id > 0))];
    if (assignedTeamIds.length) {
      await tx.insert(teamStaffAssignmentsTable).values(assignedTeamIds.map(teamId => ({ teamId, userId, clubId, role })));
    }
    return { userId };
  });
  if (!result) {
    res.status(409).json({ error: "Esiste già un membro con questa email o il recapito non è univoco." });
    return;
  }
  const { userId } = result;

  const [member] = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      role: clubMembershipsTable.role,
      joinedAt: clubMembershipsTable.joinedAt,
    })
    .from(clubMembershipsTable)
    .innerJoin(usersTable, eq(clubMembershipsTable.userId, usersTable.id))
    .where(and(eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.clubId, req.session.clubId!)));

  res.status(201).json({ ...member, activationStatus:null });
});

router.post("/clubs/me/members/:userId/resend-activation", requireAuth, (_req, res) => {
  res.status(410).json({error:"Inviti sospesi. Imposta una password nella scheda membro per l’accesso diretto."});
});

router.patch("/clubs/me/members/:userId", requireAuth, async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.userId) ? req.params.userId[0] : req.params.userId;
  const userId = parseInt(rawId, 10);

  const parsed = UpdateClubMemberRoleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { firstName, lastName, email, newPassword, role, clubSection, staffRole, registered, registrationNumber, phone, licenseType, specialization, degreeScienzeMoto, degreeScienzeMotoType, teamIds } = parsed.data;
  if (!(await validManagerTeams(role,teamIds,clubSection,req.session.clubId!))) { res.status(400).json({ error: "Squadre non valide per società e sezioni selezionate" }); return; }

  const memberships=await db.select().from(clubMembershipsTable).where(and(eq(clubMembershipsTable.userId,userId),eq(clubMembershipsTable.clubId,req.session.clubId!)));
  if(memberships.some(m=>!canAssignMemberRole(req.session.role,m.role))){res.status(403).json({error:"Non puoi modificare un account con incarichi superiori al tuo."});return;}
  if(memberships.length>1&&!memberships.some(m=>m.role===role)){res.status(409).json({error:"Sono presenti più ruoli. Gestisci i ruoli dalla scheda del membro."});return;}
  const currentTargetRole = memberships.find(m=>m.role===role)?.role??memberships[0]?.role;
  if (!currentTargetRole) {
    res.status(404).json({ error: "Member not found" });
    return;
  }
  if (!canAssignMemberRole(req.session.role, currentTargetRole) || !canAssignMemberRole(req.session.role, role)) {
    res.status(403).json({ error: "Non puoi modificare questo membro" });
    return;
  }

  type UserUpdateFields = {
    firstName?: string;
    lastName?: string;
    email?: string;
    passwordHash?: string;
  };
  const userUpdates: UserUpdateFields = {};
  if (firstName) userUpdates.firstName = firstName;
  if (lastName) userUpdates.lastName = lastName;
  if (email) userUpdates.email = email;
  if (newPassword) userUpdates.passwordHash = await bcrypt.hash(newPassword, 12);

  if (Object.keys(userUpdates).length > 0) {
    if (newPassword) await ensureAccountActivations();
    await db.transaction(async tx => {
      await tx.update(usersTable).set(userUpdates).where(eq(usersTable.id, userId));
      if (newPassword) await tx.update(activations).set({usedAt:new Date(),status:"revoked",expiresAt:new Date()})
        .where(and(activationScope({kind:"staff",clubId:req.session.clubId!,subjectId:userId}),sql`${activations.usedAt} IS NULL`));
    });
  }

  const updateSectionsArray = Array.isArray(clubSection) && clubSection.length > 0
    ? clubSection
    : undefined;

  await db
    .update(clubMembershipsTable)
    .set({
      role,
      ...(updateSectionsArray ? { clubSection: updateSectionsArray } : {}),
      staffRole: staffRole ?? null,
      registered: registered ?? false,
      registrationNumber: registrationNumber ?? null,
      phone: phone ?? null,
      licenseType: licenseType ?? null,
      specialization: specialization ?? null,
      degreeScienzeMoto: degreeScienzeMoto ?? false,
      degreeScienzeMotoType: degreeScienzeMotoType ?? null,
    })
    .where(and(eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.clubId, req.session.clubId!),eq(clubMembershipsTable.role,currentTargetRole)));

  if (teamIds !== undefined) {
    await db
      .delete(teamStaffAssignmentsTable)
      .where(and(
        eq(teamStaffAssignmentsTable.userId, userId),
        eq(teamStaffAssignmentsTable.clubId, req.session.clubId!),
        eq(teamStaffAssignmentsTable.role, currentTargetRole)
      ));

    if (teamIds.length > 0) {
      await db.insert(teamStaffAssignmentsTable).values(
        teamIds.map((teamId: number) => ({ teamId, userId, clubId: req.session.clubId!, role }))
      );
    }
  }

  const [member] = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      role: clubMembershipsTable.role,
      joinedAt: clubMembershipsTable.joinedAt,
    })
    .from(clubMembershipsTable)
    .innerJoin(usersTable, eq(clubMembershipsTable.userId, usersTable.id))
    .where(and(eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.clubId, req.session.clubId!),eq(clubMembershipsTable.role,role)));

  res.json(UpdateClubMemberRoleResponse.parse(member));
});

router.delete("/clubs/me/members/:userId", requireAuth, async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.userId) ? req.params.userId[0] : req.params.userId;
  const userId = parseInt(rawId, 10);

  const currentTargetRole = await getClubMemberRole(userId, req.session.clubId!);
  const protectedPresident=await db.select({id:clubMembershipsTable.id}).from(clubMembershipsTable).where(and(eq(clubMembershipsTable.userId,userId),eq(clubMembershipsTable.clubId,req.session.clubId!),eq(clubMembershipsTable.role,"presidente")));
  if(protectedPresident.length){res.status(403).json({error:"Il Presidente si gestisce da SuperAdmin."});return;}
  if (!currentTargetRole) {
    res.status(404).json({ error: "Member not found" });
    return;
  }
  if (!canAssignMemberRole(req.session.role, currentTargetRole)) {
    res.status(403).json({ error: "Non puoi rimuovere questo membro" });
    return;
  }

  await ensureAccountActivations();
  await db.transaction(async tx => {
    await tx.update(activations).set({ status: "revoked", expiresAt: new Date() })
      .where(activationScope({ kind: "staff", clubId: req.session.clubId!, subjectId: userId }));
    await tx.delete(clubMembershipsTable)
      .where(and(eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.clubId, req.session.clubId!)));
  });

  res.sendStatus(204);
});

export default router;
