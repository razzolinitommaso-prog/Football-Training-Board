import { db, pool, matchesTable } from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { trainingLocalDate, matchPeriodParts } from "@workspace/api-zod";
import { ensureParentTournamentAvailability, tournamentMatchScope } from "./parent-tournament-availability";
import { matchKickoff } from "./callup-rules";
import { ensureCallupRulesStorage } from "./callup-rule-storage";
import { splitPublicNotesAndPlan } from "./match-plan-notes";

type Match = typeof matchesTable.$inferSelect;
let ready: Promise<unknown> | undefined;

export function ensureTournamentDayStorage() {
  return ready ??= Promise.all([ensureParentTournamentAvailability(), ensureCallupRulesStorage()]).then(async () => {
    await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournament_day_callups (
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      tournament_key text NOT NULL,
      day date NOT NULL,
      player_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      meeting_at timestamptz NOT NULL,
      meeting_place text NOT NULL,
      snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
      published_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(club_id,team_id,tournament_key,day)
    )`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS tournament_lineup_revisions (
      id bigserial PRIMARY KEY, club_id integer NOT NULL, team_id integer NOT NULL, match_id integer NOT NULL,
      plan jsonb NOT NULL, changed_by integer NOT NULL, archived_at timestamptz NOT NULL DEFAULT now()
    )
  `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS tournament_lineup_revisions_match_idx ON tournament_lineup_revisions(club_id,match_id)`);
  }).catch(error => { ready = undefined; throw error; });
}

/** Match identity follows the same shared/legacy key already used for family availability. */
export async function resolveTournamentDay(anchor: Match) {
  const kickoff = matchKickoff(anchor);
  if (!anchor.teamId || !kickoff) return null;
  await ensureTournamentDayStorage();
  const scope = await tournamentMatchScope(pool, anchor.id);
  if (!scope || scope.clubId !== anchor.clubId || scope.teamId !== anchor.teamId) return null;
  const day = trainingLocalDate(kickoff);
  const result = await pool.query(`
    SELECT m.id FROM matches m LEFT JOIN shared_tournament_matches x ON x.match_id=m.id
    WHERE m.club_id=$1 AND m.team_id=$2
      AND ($3=CASE WHEN x.tournament_id IS NOT NULL THEN 'shared:'||x.tournament_id::text
        ELSE 'legacy:'||coalesce(m.season_id::text,'none')||':'||lower(btrim(m.competition)) END)
      AND (CASE WHEN m.is_postponed THEN CASE WHEN m.reschedule_tbd IS NOT TRUE THEN m.reschedule_date END ELSE m.date END
        AT TIME ZONE 'Europe/Rome')::date=$4::date
    ORDER BY COALESCE(CASE WHEN m.is_postponed THEN m.reschedule_date END,m.date),m.id
  `, [scope.clubId, scope.teamId, scope.key, day]);
  const ids = result.rows.map((row: { id: number }) => row.id);
  if (!ids.includes(anchor.id)) return null;
  const games = await db.select().from(matchesTable).where(and(eq(matchesTable.clubId, scope.clubId), inArray(matchesTable.id, ids)));
  return { ...scope, day, games: games.sort((a,b) => ids.indexOf(a.id)-ids.indexOf(b.id)) };
}

export function tournamentGamePlan(match: Match): Record<string, any> {
  return (match.matchPlan ?? splitPublicNotesAndPlan(match.notes).plan ?? {}) as Record<string, any>;
}

export function tournamentGameLocked(match: Match) {
  const plan = tournamentGamePlan(match);
  return Boolean(plan.tournamentLineupClosed || plan.postMatchReport || plan.postMatchConfirmation || match.result?.trim());
}

export type TournamentGameDraft = { matchId: number; duration: number; fractions: number[][]; firstPartMinutes?: number; closeLineup?: boolean };

export function readTournamentGameDraft(match: Match, capacity: number): TournamentGameDraft {
  const plan = tournamentGamePlan(match);
  const p = plan.periods?.[0];
  if (!p) return { matchId:match.id, duration:15, fractions:[[]] };
  if (!plan.tournamentDaySinglePeriod) {
    const periods = Array.isArray(plan.periods) ? plan.periods : [];
    const existing = periods.flatMap((period: Record<string, any>) =>
      matchPeriodParts(period, Boolean(plan.fourthTime)).map((minutes, index) => ({
        minutes,
        source: index === 0 ? period : index === 1 ? period.secondPart : period.additionalParts?.[index-2],
      })));
    const planned = existing.filter(part => Array.isArray(part.source?.lineupPlayerIds) &&
      part.source.lineupPlayerIds.length);
    if (!planned.length) return { matchId:match.id, duration:15, fractions:[[]] };
    const fractions = planned.slice(0,20).map(part => part.source.lineupPlayerIds.slice(0,
      Math.min(capacity, part.source.lineupStarterCount ?? capacity)));
    const duration = Math.min(180, planned.slice(0,20).reduce((total,part)=>total+part.minutes,0));
    return {matchId:match.id,duration,fractions,
      ...(fractions.length===2 ? {firstPartMinutes:planned[0].minutes}: {})};
  }
  const duration = Number.parseFloat(String(p.minutes));
  const parts = matchPeriodParts(p,false);
  const fractions = parts.map((_, index) => {
    const source = index === 0 ? p : index === 1 ? p.secondPart : p.additionalParts?.[index-2];
    return (Array.isArray(source?.lineupPlayerIds) ? source.lineupPlayerIds : []).slice(0,source?.lineupStarterCount ?? capacity);
  });
  return { matchId:match.id, duration:Number.isFinite(duration) && duration > 0 ? duration : 15, fractions,
    ...(parts.length === 2 ? { firstPartMinutes:parts[0] } : {}) };
}

/** A saved fraction may be emptied deliberately, but never silently on publication or navigation. */
export function tournamentLineupCleared(previous: TournamentGameDraft, next: TournamentGameDraft) {
  const hadStarters=previous.fractions.some(part=>part.length>0);
  return hadStarters && (!next.fractions.some(part=>part.length>0) ||
    previous.fractions.length===next.fractions.length && previous.fractions.some((part,index)=>part.length>0&&!next.fractions[index].length));
}

export function validTournamentGameDraft(value: unknown, playerIds: number[], capacity: number): value is TournamentGameDraft {
  const game = value as TournamentGameDraft;
  if (!game || !Number.isSafeInteger(game.matchId) || !Number.isFinite(game.duration) || game.duration < 1 || game.duration > 180 ||
      !Array.isArray(game.fractions) || game.fractions.length < 1 || game.fractions.length > Math.min(20,Math.floor(game.duration*4))) return false;
  if (game.closeLineup !== undefined && typeof game.closeLineup !== "boolean") return false;
  if (game.firstPartMinutes !== undefined && (game.fractions.length !== 2 || !Number.isFinite(game.firstPartMinutes) || game.firstPartMinutes < .25 || game.firstPartMinutes > game.duration-.25)) return false;
  return game.fractions.every(ids => Array.isArray(ids) && ids.length <= capacity && new Set(ids).size === ids.length &&
    ids.every(id => Number.isSafeInteger(id) && playerIds.includes(id)));
}

/** Each fixture remains a real match with its own single period, fractions and eventual actual report. */
export function buildTournamentGamePlan(match: Match, game: TournamentGameDraft, roster: number[], capacity: number,
  meeting: { at:string; place:string; key:string; day:string }) {
  const old = tournamentGamePlan(match);
  const period = old.tournamentDaySinglePeriod ? old.periods?.[0] ?? {} : {};
  const makePart = (index: number) => {
    const starters = game.fractions[index];
    const previous = index === 0 ? period : index === 1 ? period.secondPart ?? {} : period.additionalParts?.[index-2] ?? {};
    const { secondPart, additionalParts, fractionCount, firstPartMinutes, thirdPartMinutes, splitAtHalf, ...base } = previous;
    return { ...base, key:index===0?"t1":index===1?"t1-second":"t1-part-"+(index+1), label:index===0?"Partita":"Frazione "+(index+1),
      minutes:String(game.duration), format:capacity+"v"+capacity, lineupManual:true, rotationAuto:false,
      lineupPlayerIds:[...starters,...roster.filter(id=>!starters.includes(id))], lineupStarterCount:starters.length,
      ...(previous.lineupGoalkeeperId && !starters.includes(previous.lineupGoalkeeperId) ? {lineupGoalkeeperId:null}:{}),
      lineupPositions:Object.fromEntries(Object.entries(previous.lineupPositions??{}).filter(([id])=>roster.includes(Number(id)))) };
  };
  const { lineupSolutions, activeSolutionId, fourthPeriodDraft, ...rest } = old;
  return { ...rest, fourthTime:false, tournamentDay:{key:meeting.key,date:meeting.day}, tournamentDaySinglePeriod:true,
    tournamentLineupClosed:game.closeLineup===true,
    ...(!old.tournamentDaySinglePeriod && old.periods?.length ? {previousTournamentPlan:{
      periods:old.periods,lineupSolutions,activeSolutionId,fourthPeriodDraft,fourthTime:old.fourthTime
    }} : {}),
    convocationAt:meeting.at, convocationPlace:meeting.place, periods:[{...makePart(0),fractionCount:game.fractions.length,
      ...(game.fractions.length===2 ? {firstPartMinutes:game.firstPartMinutes??game.duration/2}:{}),
      ...(game.fractions.length>1 ? {secondPart:makePart(1)}:{}),
      ...(game.fractions.length>2 ? {additionalParts:game.fractions.slice(2).map((_,i)=>makePart(i+2))}:{})}] };
}
