import type { SharedProgramImportEntry as Entry } from "./shared-tournament-import";

const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
const pairKey = (home: string, away: string) => JSON.stringify([normalize(home), normalize(away)].sort());
const groupKey = (entry: Entry) => JSON.stringify([entry.tournamentPhaseId ?? "", normalize(entry.phase), normalize(entry.group)]);
const fieldKey = (field: string) => normalize(field).replace(/^campo\s*(\d+)$/, "$1");
export const isSharedRoundRobinFixture = (entry: Entry) => /^(giron[ei]|andata|ritorno|campionato|round robin)(\s|$)/i.test(entry.phase.trim()) && !/\b(final[ei]|semifinal[ei]|quarti|piazzamento|posto)\b/i.test(entry.group);
const sameTime = (first: Entry, second: Entry) => !!first.date && !!second.date && Date.parse(first.date) === Date.parse(second.date);
const names = (entries: Entry[]) => [...new Map(entries.flatMap(entry => [entry.homeTeam, entry.awayTeam]).filter(name => name.trim()).map(name => [normalize(name), name])).values()];

export function recalculateSharedTournament(program: Entry[], removeNames: string[], invited: string[], createId = () => crypto.randomUUID()) {
  const removedNames = new Set(removeNames.map(normalize));
  const ownNames = new Set(program.flatMap(entry => entry.ownSide === "home" ? [normalize(entry.homeTeam)] : entry.ownSide === "away" ? [normalize(entry.awayTeam)] : []));
  if ([...removedNames].some(name => ownNames.has(name))) throw Error("La squadra della società non può essere rimossa dal programma.");
  const includesRemoved = (entry: Entry) => removedNames.has(normalize(entry.homeTeam)) || removedNames.has(normalize(entry.awayTeam));
  const removed = program.filter(includesRemoved);
  const kept = program.filter(entry => !includesRemoved(entry));
  const nextInvited = invited.filter(name => !removedNames.has(normalize(name)));
  const groups = new Map<string, Entry[]>();
  for (const entry of program.filter(isSharedRoundRobinFixture)) {
    const key = groupKey(entry);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const added: Entry[] = [];
  groupsLoop: for (const [key, entries] of groups) {
    if (removedNames.size && !entries.some(includesRemoved)) continue;
    const current = kept.filter(entry => groupKey(entry) === key && isSharedRoundRobinFixture(entry));
    const roster = names(entries).filter(name => !removedNames.has(normalize(name)));
    const seen = new Set(current.map(entry => pairKey(entry.homeTeam, entry.awayTeam)));
    const freeSlots = removed.filter(entry => groupKey(entry) === key && entry.date).sort((a,b) => Date.parse(a.date)-Date.parse(b.date));
    const candidates = [...freeSlots];
    const source = entries[0];
    for (let i=0; i<roster.length; i++) for (let j=i+1; j<roster.length; j++) {
      const homeTeam = roster[i], awayTeam = roster[j];
      const pair = pairKey(homeTeam, awayTeam);
      if (seen.has(pair)) continue;
      seen.add(pair);
      const slotIndex = candidates.findIndex(slot => ![...kept, ...added].some(entry => sameTime(entry, slot) && (
        [entry.homeTeam, entry.awayTeam].some(name => normalize(name) === normalize(homeTeam) || normalize(name) === normalize(awayTeam)) ||
        !entry.field || !slot.field || fieldKey(entry.field) === fieldKey(slot.field)
      )));
      const slot = slotIndex < 0 ? undefined : candidates.splice(slotIndex, 1)[0];
      const ownSide = ownNames.has(normalize(homeTeam)) ? "home" : ownNames.has(normalize(awayTeam)) ? "away" : "none";
      added.push({ id: createId(), date: slot?.date ?? "", field: slot?.field, tournamentPhaseId: source.tournamentPhaseId, finalsPolicy: source.finalsPolicy, phase: source.phase, group: source.group, homeTeam, awayTeam, ownSide });
      if (kept.length + added.length > 250) break groupsLoop;
    }
  }
  return { removed, kept, added, invited: nextInvited, program: [...kept, ...added], unassigned: added.filter(entry => !entry.date).length, hasOtherStages: kept.some(entry => !isSharedRoundRobinFixture(entry)) };
}
