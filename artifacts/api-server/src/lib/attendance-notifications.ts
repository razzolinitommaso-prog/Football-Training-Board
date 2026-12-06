import { ensureCallupRulesStorage, notifyChild } from "./callup-rule-storage";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, trainingAttendancesTable, trainingSessionsTable, playersTable } from "@workspace/db";
import { removeAbsentFromSessionPlan } from "./training-session-attendance";
import { sendParentNotificationEmail } from "./parent-email";

export const staffAttendance = sql`NOT (${trainingAttendancesTable.status} IN ('requested', 'absent') AND COALESCE(${trainingAttendancesTable.notes}, '') LIKE 'Genitore:%')`;

export async function saveAttendanceAndNotify(input:{clubId:number;sessionId:number;playerId:number;id?:number;status?:string;notes?:string|null}) {
  await ensureCallupRulesStorage();
  const result=await db.transaction(async tx=>{
    // Serialize appello and station planning for the same session.
    await tx.execute(sql`SELECT id FROM training_sessions WHERE id=${input.sessionId} AND club_id=${input.clubId} FOR UPDATE`);
    // All attendance write paths share this lock, including the first insert.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.clubId}|${input.sessionId}|${input.playerId}`}))`);
    const [existing]=await tx.select().from(trainingAttendancesTable).where(and(eq(trainingAttendancesTable.clubId,input.clubId),eq(trainingAttendancesTable.trainingSessionId,input.sessionId),eq(trainingAttendancesTable.playerId,input.playerId),input.id?eq(trainingAttendancesTable.id,input.id):staffAttendance)).orderBy(asc(trainingAttendancesTable.id)).limit(1);
    if (existing?.notes === "Richiesta squadra supplementare approvata") return null;
    if(input.id&&!existing)return null;
    const status=input.status??existing?.status??"present";
    const legacyParent=Boolean(existing&&["requested","absent"].includes(existing.status)&&(existing.notes??"").startsWith("Genitore:"));
    const incomingNotes=input.notes===undefined?existing?.notes:input.notes;
    const prefix = "[FTB_ATTENDANCE_META]";
    const legacyMeta = existing?.notes?.split(/\r?\n/).find(line => line.startsWith(prefix));
    const userNotes = (incomingNotes ?? "").startsWith("Genitore:") ? [] : (incomingNotes ?? "").split(/\r?\n/).filter(line => !line.startsWith(prefix));
    const cleanNotes = [...userNotes, legacyMeta].filter(Boolean).join("\n") || null;
    const [record]=existing?await tx.update(trainingAttendancesTable).set({status,notes:cleanNotes}).where(eq(trainingAttendancesTable.id,existing.id)).returning():await tx.insert(trainingAttendancesTable).values({clubId:input.clubId,trainingSessionId:input.sessionId,playerId:input.playerId,status,notes:cleanNotes??null}).returning();
    if(["absent","injured"].includes(status))await removeAbsentFromSessionPlan(tx,input.clubId,input.sessionId,input.playerId);
    const messages:{parentUserId:number;title:string;message:string}[]=[];
    if((status==="present"||status==="absent")&&(status!==existing?.status||legacyParent)){
      const [player]=await tx.select({firstName:playersTable.firstName,lastName:playersTable.lastName}).from(playersTable).where(and(eq(playersTable.clubId,input.clubId),eq(playersTable.id,input.playerId))).limit(1);
      const [session]=await tx.select({title:trainingSessionsTable.title,scheduledAt:trainingSessionsTable.scheduledAt}).from(trainingSessionsTable).where(and(eq(trainingSessionsTable.clubId,input.clubId),eq(trainingSessionsTable.id,input.sessionId))).limit(1);
      if(!player||!session)throw new Error("Seduta o giocatore non disponibili");
      const correction=!legacyParent&&existing&&(existing.status==="present"||existing.status==="absent");
      const title=correction?"Aggiornamento appello allenamento":"Appello allenamento";
      const message=`${correction?"Rettifica: ":""}${player.firstName} ${player.lastName} risulta ${status==="present"?"presente":"assente"} all'allenamento "${session.title}" del ${session.scheduledAt.toLocaleString("it-IT",{timeZone:"Europe/Rome"})}.`;
      const parents = await notifyChild(tx, { clubId: input.clubId, playerId: input.playerId, type: "training_attendance", title, message });
      messages.push(...parents.map(parentUserId => ({ parentUserId, title, message })));
    }
    return {record,created:!existing,messages};
  });
  if(!result)return null;
  // Persisted in-app notifications survive SMTP failures. The existing mail
  // service delivers only when SMTP and a parent's email are configured.
  await Promise.allSettled(result.messages.slice(0,1).map(message=>sendParentNotificationEmail({...message,clubId:input.clubId,playerId:input.playerId})));
  return {record:result.record,created:result.created};
}

/** Clear the staff entry while preserving any historical parent reply. */
export async function clearRecordedAttendance(input: { clubId: number; sessionId: number; playerId: number; id: number; status: string }) {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM training_sessions WHERE id=${input.sessionId} AND club_id=${input.clubId} FOR UPDATE`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.clubId}|${input.sessionId}|${input.playerId}`}))`);
    const staffRecords = and(
      eq(trainingAttendancesTable.clubId, input.clubId),
      eq(trainingAttendancesTable.trainingSessionId, input.sessionId),
      eq(trainingAttendancesTable.playerId, input.playerId),
      staffAttendance,
    );
    const [current] = await tx.select({ id: trainingAttendancesTable.id, status: trainingAttendancesTable.status, notes: trainingAttendancesTable.notes })
      .from(trainingAttendancesTable).where(staffRecords).orderBy(asc(trainingAttendancesTable.id)).limit(1);
    if (current?.id !== input.id || current.status !== input.status || current.notes === "Richiesta squadra supplementare approvata") return false;
    await tx.delete(trainingAttendancesTable).where(staffRecords);
    return true;
  });
}
