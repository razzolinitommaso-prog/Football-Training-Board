import type { SharedTournamentPhase } from "@workspace/api-zod";
import type { MatchPdfImportResult } from "./match-calendar-pdf";

export type SharedProgramImportEntry = {
  id:string; date:string; homeTeam:string; awayTeam:string; phase:string; group:string; field?:string;
  ownSide:"none"|"home"|"away"; matchId?:number; tournamentPhaseId?:string; finalsPolicy?:"program-only";
};
const normalize=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
const identity=(entry:{date:string;homeTeam:string;awayTeam:string})=>[new Date(entry.date).toISOString(),normalize(entry.homeTeam),normalize(entry.awayTeam)].join("|");
const romeParts=(date:Date)=>Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(part=>[part.type,part.value]));
/** Use configured phases to resolve a missing/inferred year, without changing
 * the parser or its club/alias matching. Ambiguous dates remain for review. */
export function alignImportedTournamentYear(value:string,phases:SharedTournamentPhase[]):string {
  const date=new Date(value);if(!Number.isFinite(date.getTime())||!phases.length)return value;
  const parts=romeParts(date),day=`${parts.year}-${parts.month}-${parts.day}`;
  if(phases.some(phase=>day>=phase.startDate&&day<=phase.endDate))return value;
  const candidates:string[]=[];
  for(const year of [Number(parts.year)-1,Number(parts.year)+1]) {
    const target=`${year}-${parts.month}-${parts.day}`;
    if(!phases.some(phase=>target>=phase.startDate&&target<=phase.endDate))continue;
    const wall=Date.UTC(year,Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));
    let instant=wall;
    for(let i=0;i<3;i++) {const p=romeParts(new Date(instant));instant+=wall-Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute),Number(p.second));}
    const result=new Date(instant),p=romeParts(result);
    if(`${p.year}-${p.month}-${p.day}`===target&&p.hour===parts.hour&&p.minute===parts.minute&&p.second===parts.second)candidates.push(result.toISOString());
  }
  return candidates.length===1?candidates[0]:value;
}

/** Map outcomes already recognized by the existing parser; no new society/alias matching. */
export function mergeSharedTournamentImport(parsed:MatchPdfImportResult, existing:SharedProgramImportEntry[], phases:SharedTournamentPhase[], clubName:string) {
  const source=parsed.tournamentProgram?.length?parsed.tournamentProgram:parsed.recognized.map(row=>({
    date:row.date,homeTeam:row.homeAway==="home"?clubName:row.opponent,awayTeam:row.homeAway==="home"?row.opponent:clubName,phase:"Gironi",group:"",
  }));
  if(!source.length)throw Error("Nessuna gara riconosciuta nel documento.");
  const result=[...existing],byKey=new Map(result.map((entry,index)=>[identity(entry),index]));
  let added=0,matched=0,correctedDates=0;
  for(const entry of source){
    if(("kind" in entry && entry.kind==="composition")||!entry.date||!entry.homeTeam||!entry.awayTeam)continue;
    if(!Number.isFinite(new Date(entry.date).getTime()))throw Error("Una gara non ha una data valida. Verifica il documento prima di importare.");
    const date=alignImportedTournamentYear(entry.date,phases);
    if(new Date(date).getTime()!==new Date(entry.date).getTime())correctedDates++;
    const key=identity({...entry,date}),index=byKey.get(key),previous=index===undefined?undefined:result[index];
    const recognized=parsed.recognized.find(row=>row.date===entry.date&&(
      row.homeAway==="home"?normalize(row.opponent)===normalize(entry.awayTeam):normalize(row.opponent)===normalize(entry.homeTeam)) &&
      source.filter(candidate=>candidate.date===row.date && (row.homeAway==="home"?normalize(candidate.awayTeam)===normalize(row.opponent):normalize(candidate.homeTeam)===normalize(row.opponent))).length===1);
    const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date(date));
    const compatible=phases.filter(phase=>day>=phase.startDate&&day<=phase.endDate);
    const next:SharedProgramImportEntry={
      ...previous,id:previous?.id??crypto.randomUUID(),date,homeTeam:entry.homeTeam,awayTeam:entry.awayTeam,
      phase:entry.phase??"Gironi",group:entry.group??"",ownSide:parsed.selectedTournamentSociety ? recognized?.homeAway??"none" : previous?.ownSide??("kind" in entry && entry.kind==="fixture_placeholder"?"none":recognized?.homeAway??"none"),
      ...("field" in entry&&typeof entry.field==="string"?{field:entry.field}:{}),
      tournamentPhaseId:previous?.tournamentPhaseId??(compatible.length===1?compatible[0].id:undefined),
      ...("finalsPolicy" in entry&&entry.finalsPolicy==="program-only"?{finalsPolicy:"program-only" as const}:{}),
    };
    if(index===undefined){byKey.set(key,result.length);result.push(next);added++;}else{result[index]=next;matched++;}
  }
  if(!added&&!matched)throw Error("Il documento non contiene gare con data e squadre riconoscibili.");
  if(result.length>250)throw Error("Il programma supera 250 gare. Importa un documento dedicato a questa annata.");
  return {program:result,added,matched,correctedDates};
}
