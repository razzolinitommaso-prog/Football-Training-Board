import type { Request } from "express";
import { and,eq,inArray } from "drizzle-orm";
import { db,teamsTable,trainingSessionsTable } from "@workspace/db";
import { readGuideline } from "@workspace/api-zod";
import { getAssignedTeamIds,resolveAllowedClubSections } from "./club-scope";

// Guidance is visible to current sector staff, including assignments made after publication.
// A coach's independent proposal remains private to its author and explicit recipients.
export async function canReadUniversalGuide(req: Request, session: typeof trainingSessionsTable.$inferSelect) {
  const guide=readGuideline(session.notes);
  if(!guide||guide.sourceGuideId||session.sessionKind!=="tipo"||session.clubId!==req.session.clubId||!["coach","fitness_coach","athletic_director"].includes(req.session.role??""))return false;
  if(!(await resolveAllowedClubSections(req,guide.section))?.includes(guide.section))return false;
  const ids=await getAssignedTeamIds(req.session.userId!,req.session.clubId!);
  if(!ids.length)return false;
  const rows=await db.select({id:teamsTable.id}).from(teamsTable).where(and(eq(teamsTable.clubId,req.session.clubId!),inArray(teamsTable.id,ids),eq(teamsTable.clubSection,guide.section))).limit(1);
  return rows.length>0;
}
