import type { MatchPdfImportResult } from "./match-calendar-pdf";
const key = (name:string) => name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("it").replace(/\s+/g," ").trim();
const fixtures = (parsed:MatchPdfImportResult) => (parsed.tournamentProgram ?? []).filter(e => (!e.kind || e.kind === "match") && e.homeTeam?.trim() && e.awayTeam?.trim() && key(e.homeTeam) !== key(e.awayTeam));
export function tournamentSocietyChoices(parsed:MatchPdfImportResult) {
  const choices = new Map<string,{name:string;games:number}>();
  for(const entry of fixtures(parsed)) for(const name of [entry.homeTeam,entry.awayTeam]) {
    const normalized=key(name),previous=choices.get(normalized);
    choices.set(normalized,{name:previous?.name ?? name.trim(),games:(previous?.games ?? 0)+1});
  }
  return [...choices.values()].sort((a,b)=>a.name.localeCompare(b.name,"it"));
}
/** An explicit choice applies only to this preview; never changes the club or its aliases. */
export function selectTournamentSociety(parsed:MatchPdfImportResult, name:string, competition:string):MatchPdfImportResult {
  if(!tournamentSocietyChoices(parsed).some(choice=>key(choice.name)===key(name))) throw Error("Seleziona una società letta nel programma.");
  const recognized = fixtures(parsed).flatMap(entry => {
    const home=key(entry.homeTeam)===key(name),away=key(entry.awayTeam)===key(name);
    if(home===away)return [];
    return [{date:entry.date,opponent:home?entry.awayTeam:entry.homeTeam,homeAway:home?"home" as const:"away" as const,
      competition,location:null,notes:`Società nel programma: ${name}${entry.group?` · ${entry.group}`:""}`}];
  });
  return {...parsed,recognized,selectedTournamentSociety:name};
}
