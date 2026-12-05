import type {MatchPdfImportResult,TournamentProgramEntry} from './match-calendar-pdf';
export type TournamentVisionResult={tournamentName?:string|null;matches:{homeTeam:string|null;awayTeam:string|null;date:string|null;time:string|null;field:string|null;venue?:string|null;confidence:number}[];warnings:string[];visibleMatchRows?:number|null;complete?:boolean};
/** Escalate empty/partial extraction as well as scanned-image uncertainty. */
export function auditTournamentReading(parsed:MatchPdfImportResult):MatchPdfImportResult {
 if(parsed.readingReview)return parsed;
 const count=parsed.tournamentProgram?.length??0;
 if(count>0&&parsed.totalDateLines<=count)return parsed;
 return {...parsed,readingReview:{source:'document',expectedRows:parsed.totalDateLines||null,complete:false,warnings:[count?'Alcuni riferimenti a date o orari non sono stati trasformati in gare: verifica il programma.':'Non è stato ricostruito un programma completo dal documento.']}};
}
/** Treat model output as untrusted data; never invent dates, opponents or times. */
export function reviewTournamentVision(payload:TournamentVisionResult,local:MatchPdfImportResult):MatchPdfImportResult {
 const warnings=[...(payload.warnings??[])],program:TournamentProgramEntry[]=[],seen=new Set<string>();
 let invalid=0,duplicates=0;
 for(const row of payload.matches??[]){
  const home=row.homeTeam?.trim(),away=row.awayTeam?.trim();
  if(!home||!away||home.toLocaleLowerCase()===away.toLocaleLowerCase()){invalid++;continue;}
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(row.date??''),time=/^(\d{1,2}):(\d{2})$/.exec(row.time??'');
  let date='';
  if(match&&time&&+time[1]<24&&+time[2]<60){
   const d=new Date(+match[1],+match[2]-1,+match[3],+time[1],+time[2]);
   if(d.getFullYear()===+match[1]&&d.getMonth()===+match[2]-1&&d.getDate()===+match[3])date=d.toISOString();
  }
  if(!date)warnings.push(`Data o orario da completare: ${home} – ${away}.`);
  if(!Number.isFinite(row.confidence)||row.confidence<0.8)warnings.push(`Lettura incerta: ${home} – ${away}.`);
  const key=JSON.stringify([date,row.time,row.field,home.toLocaleLowerCase(),away.toLocaleLowerCase()]);
  if(seen.has(key)){duplicates++;continue;}seen.add(key);
  program.push({id:key,date,homeTeam:home,awayTeam:away,group:row.field?`Campo ${row.field}`:null,kind:'match',finalsPolicy:'program-only'});
 }
 if(invalid)warnings.push(`${invalid} righe senza due squadre distinte: verifica il documento.`);
 if(duplicates)warnings.push(`${duplicates} righe duplicate nella lettura AI: verifica il documento.`);
 const expected=local.readingReview?.expectedRows??null,visible=payload.visibleMatchRows;
 const complete=payload.complete===true&&typeof visible==='number'&&visible===program.length&&(expected===null||program.length>=expected)&&warnings.length===0;
 if(!complete)warnings.push('Lettura AI da verificare prima di importare.');
 // A shorter or empty model answer must never silently discard the local programme.
 if(program.length<(local.tournamentProgram?.length??0))return {...local,readingReview:{source:local.readingReview?.source??'document',expectedRows:expected,complete:false,warnings:[...warnings,'La lettura locale è stata conservata perché contiene più gare.']}};
 return {recognized:[],tournamentProgram:program,discarded:invalid,totalDateLines:program.length,readingReview:{source:'ai',expectedRows:visible??expected,complete,warnings:[...new Set(warnings)]}};
}
