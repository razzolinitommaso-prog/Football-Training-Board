const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'),web=createRequire(path.join(root,'artifacts/football-training-board/package.json'));
const out=path.join(root,'.tools/tournament-reading-review.cjs');
createRequire(web.resolve('vite'))('esbuild').buildSync({stdin:{contents:`export * from './artifacts/football-training-board/src/lib/tournament-ocr-table';export * from './artifacts/football-training-board/src/lib/tournament-ai-review';`,resolveDir:root,loader:'ts'},bundle:true,format:'cjs',platform:'node',outfile:out});
const {tournamentTableTop,ocrFixtureTimeAnchors,readOcrFixtureTable,recoverScannedFieldLabels,reviewTournamentVision,auditTournamentReading}=require(out);
function table(scale,offset,header){
 const word=(text,x,y,width)=>({text,bbox:{x0:offset+x*scale,y0:y*scale,x1:offset+(x+width)*scale,y1:(y+12)*scale}});
 const lines=Array.from({length:12},(_,i)=>{const y=300+i*22,words=[word(String(i%3+1),30,y,10),word('14:'+String(i*5%60).padStart(2,'0'),120,y,42),word('ATLETICA_'+i,240,y,160),word('—',500,y,12),word('SPORT_'+i,560,y,160)];return {text:words.map(w=>w.text).join(' '),words,bbox:{x0:offset,y0:y*scale,x1:offset+800*scale,y1:(y+12)*scale}};});
 if(header)lines.unshift({text:header,words:[],bbox:{x0:offset,y0:260*scale,x1:offset+800*scale,y1:280*scale}});
 return {lines};
}
for(const scale of [.5,1,2.4])for(const offset of [0,150])for(const header of [null,'CAMPO ORA GARA','FIELD TIME MATCH']){
 const data=table(scale,offset,header);assert.equal(ocrFixtureTimeAnchors(data).length,12);assert.ok(tournamentTableTop(data)>0);const fixtures=readOcrFixtureTable(data);assert.equal(fixtures.length,12);assert.equal(fixtures[7].homeTeam,'ATLETICA_7');assert.equal(fixtures[7].awayTeam,'SPORT_7');assert.equal(fixtures[7].time,'14:35');
}

const fieldProgramme = table(1,0,'CAMPO ORA GARA');
for(const [i,line] of fieldProgramme.lines.slice(1).entries()){
  line.words[1].text='14:'+String(Math.floor(i/3)*15).padStart(2,'0');
  line.words[0].confidence=99;
}
const scheduleRows=readOcrFixtureTable(fieldProgramme);
assert.equal(scheduleRows.length,12);
const damaged={...fieldProgramme,lines:fieldProgramme.lines.map(line=>({...line,words:line.words.map(word=>({...word}))}))};
damaged.lines[11].words[0].text='73';
damaged.lines[11].words[0].confidence=70;
const repaired=recoverScannedFieldLabels(readOcrFixtureTable(damaged),damaged);
assert.deepEqual(repaired.map(row=>row.field),scheduleRows.map(row=>row.field));
damaged.lines[11].words[0].confidence=99;
assert.equal(recoverScannedFieldLabels(readOcrFixtureTable(damaged),damaged)[10].field,'73');

const dual={lines:[...table(1,0,null).lines,...table(1,1000,null).lines]};assert.equal(ocrFixtureTimeAnchors(dual).length,24);
assert.equal(tournamentTableTop({lines:[table(1,0,null).lines[0]]}),null,'one isolated caption time is not a table');
const local={recognized:[],tournamentProgram:[],discarded:0,totalDateLines:0,readingReview:{source:'ocr',expectedRows:2,complete:false,warnings:['Partial']}};
const matches=Array.from({length:2},(_,i)=>({homeTeam:'Team '+i,awayTeam:'Other '+i,date:'2027-01-03',time:'14:30',field:String(i+1),confidence:.98}));
const payload={matches,warnings:[],visibleMatchRows:2,complete:true},before=JSON.stringify(local);
assert.equal(auditTournamentReading(local),local,'existing review is retained');
const native={recognized:[],tournamentProgram:matches,discarded:0,totalDateLines:2};
assert.equal(auditTournamentReading(native),native,'complete native extraction is unchanged');
assert.equal(auditTournamentReading({...native,totalDateLines:3}).readingReview.complete,false);
assert.equal(auditTournamentReading({...native,tournamentProgram:[],totalDateLines:0}).readingReview.complete,false);
const valid=reviewTournamentVision(payload,local);assert.equal(valid.readingReview.complete,true);assert.equal(valid.tournamentProgram.length,2);assert.equal(valid.recognized.length,0);assert.equal(JSON.stringify(local),before);
const unknown=reviewTournamentVision({...payload,matches:[{...matches[0],date:null,time:null},matches[1]]},local);assert.equal(unknown.tournamentProgram[0].date,'');assert.equal(unknown.readingReview.complete,false);
const badDate=reviewTournamentVision({...payload,matches:[{...matches[0],date:'2027-02-31'},matches[1]]},local);assert.equal(badDate.tournamentProgram[0].date,'');
const duplicate=reviewTournamentVision({...payload,matches:[matches[0],matches[0]]},local);assert.equal(duplicate.tournamentProgram.length,1);assert.equal(duplicate.readingReview.complete,false);
assert.equal(reviewTournamentVision({...payload,visibleMatchRows:3},local).readingReview.complete,false);
assert.equal(reviewTournamentVision({...payload,matches:[{...matches[0],confidence:.3},matches[1]]},local).readingReview.complete,false);
const longer={...local,tournamentProgram:valid.tournamentProgram};const shorter=reviewTournamentVision({...payload,matches:[]},longer);assert.equal(shorter.tournamentProgram,longer.tournamentProgram);assert.equal(shorter.readingReview.complete,false);
console.log('PASS general reading: 18 header/scale/offset variants, unrelated club names, multiple time columns, AI completeness/counts/duplicates/uncertainty, unknown and invalid dates, local result preserved. No model call or real data writes.');

const ts=require('typescript'),vm=require('node:vm');
const sourcePath=path.join(root,'artifacts/football-training-board/src/pages/calendari/TeamCalendar.tsx'),source=fs.readFileSync(sourcePath,'utf8'),ast=ts.createSourceFile(sourcePath,source,ts.ScriptTarget.Latest,true);
let mutationSource='';function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='importTournamentProgramMutation')mutationSource=node.getText(ast);ts.forEachChild(node,visit);}visit(ast);assert.ok(mutationSource);
(async()=>{
 let parsed=local,answer=payload,status=200,requests=0,chosen=[];
 const fixture={...local,tournamentProgram:[{id:'one',date:'2027-01-03T13:30:00Z',homeTeam:'OUR CLUB',awayTeam:'Other 0',kind:'match'}]};
 const value={exports:{}};
 vm.runInNewContext(ts.transpileModule('const '+mutationSource+';module.exports=importTournamentProgramMutation;',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  module:value,exports:value.exports,useMutation:options=>options,FormData,Error,
  parseTournamentProgramCloneFileWithTwinEngines:async()=>parsed,reviewTournamentVision,auditTournamentReading,
  setTournamentReadingReview:()=>{},setImageOcrStatus:()=>{},team:{name:'Example team',category:'Example'},clubLabel:'OUR CLUB',clubImportAliases:[],withApi:p=>p,
  aiTournamentSideMatchesOwnTeam:(name,aliases)=>aliases.includes(name),
  tournamentSocietyChoice:{choose:async result=>{chosen.push(result);return result;}},
  fetch:async(url,request)=>{requests++;assert.equal(url,'/api/tournament-ai/parse');assert.equal(request.credentials,'include');assert.equal(request.method,'POST');assert.ok(request.body.get('file'));return {ok:status===200,status,json:async()=>answer};},
 });
 const file=new File(['synthetic programme'],'Programme.png',{type:'image/png'});
 parsed={...fixture,readingReview:{...local.readingReview,complete:true}};await value.exports.mutationFn(file);assert.equal(requests,0,'verified local programme never needs a model call');
 parsed=fixture;answer={...payload,matches:matches.map(m=>({...m,homeTeam:'OUR CLUB'}))};let result=await value.exports.mutationFn(file);assert.equal(requests,1);assert.equal(result.recognized.length,2);assert.equal(result.readingReview.source,'ai');assert.equal(result.readingReview.complete,true);
 status=503;result=await value.exports.mutationFn(file);assert.equal(result.tournamentProgram,fixture.tournamentProgram);assert.equal(result.readingReview.complete,false);assert.ok(result.readingReview.warnings.some(w=>w.includes('AI non disponibile')));
 status=502;result=await value.exports.mutationFn(file);assert.equal(result.readingReview.complete,false);assert.equal(chosen.length,4,'every path passes through the one-time society decision');
 console.log('PASS unified button pipeline: verified local path, model fallback and own-team rows, unavailable/failed AI visible, local data kept, society choice shared; no external model call.');
})().catch(error=>{console.error(error);process.exitCode=1;});
