const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const path=require('node:path');
module.exports=async({base,pg})=>{
  const XLSX=createRequire(path.resolve('artifacts/football-training-board/package.json'))('xlsx');
  const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet([{Giocatore:'Atleta di collaudo',Presenze:3}]),'Dati');
  const excel=XLSX.write(workbook,{bookType:'xlsx',type:'buffer'});
  const pdf=Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF');
  async function prepare(bytes,name,headers={}){const r=await fetch(base+'/export-downloads',{method:'POST',headers:{'content-type':'application/octet-stream','x-export-filename':encodeURIComponent(name),'x-role':'coach',...headers},body:bytes});return{status:r.status,data:await r.json()};}
  async function get(url,headers={}){return fetch(base+url.replace('/api',''),{headers:{'x-role':'coach',...headers}});}
  const p=await prepare(pdf,'Test motori à.pdf');assert.equal(p.status,201,JSON.stringify(p));
  assert.match(p.data.downloadUrl,/^\/api\/export-downloads\/[a-f0-9]{64}\?ticket=[a-f0-9]{64}$/);
  const noSession={'x-no-session':'1','x-anonymous':'1'};
  assert.equal((await get(p.data.url,noSession)).status,401,'raw URL still requires authentication');
  const browserFile=await get(p.data.downloadUrl,noSession);assert.equal(browserFile.status,200,'navigation without cookies or Authorization uses a file-only grant');assert.deepEqual(Buffer.from(await browserFile.arrayBuffer()),pdf);
  const preview=await get(p.data.downloadUrl+'&disposition=inline',noSession);assert.match(preview.headers.get('content-disposition'),/^inline;/);
  assert.equal((await get(p.data.url+'?ticket='+'0'.repeat(64),noSession)).status,404);
  assert.equal((await get(p.data.url+'?ticket=bad',noSession)).status,404);
  const r=await get(p.data.url);assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/^attachment;/);assert.match(r.headers.get('content-disposition'),/filename\*=UTF-8''Test%20motori%20%C3%A0.pdf/);assert.match(r.headers.get('content-type'),/application\/pdf/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.match(r.headers.get('cache-control'),/no-store/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),pdf);
  assert.match((await get(p.data.url+'?disposition=inline')).headers.get('content-disposition'),/^inline;/);
  for(const headers of [{'x-club':'2'},{'x-user':'2'},{'x-role':'parent'},{'x-child':'102'}])assert.equal((await get(p.data.url,headers)).status,404);
  assert.equal((await get(p.data.url,{'x-anonymous':'1'})).status,401);
  const x=await prepare(excel,'Registro.xlsx');assert.equal(x.status,201,JSON.stringify(x));const xr=await get(x.data.url);const actual=Buffer.from(await xr.arrayBuffer());assert.deepEqual(actual,excel);assert.equal(XLSX.utils.sheet_to_json(XLSX.read(actual,{type:'buffer'}).Sheets.Dati)[0].Presenze,3);
  assert.equal((await get(x.data.url+'?'+p.data.downloadUrl.split('?')[1],noSession)).status,404,'ticket cannot authorize a different file');
  const browserExcel=await get(x.data.downloadUrl,noSession);assert.equal(browserExcel.status,200);assert.deepEqual(Buffer.from(await browserExcel.arrayBuffer()),excel);
  assert.match((await get(x.data.url+'?disposition=inline')).headers.get('content-disposition'),/^attachment;/);
  assert.equal((await prepare(Buffer.from('html'),'file.html')).status,400);assert.equal((await prepare(Buffer.from('not pdf'),'file.pdf')).status,400);assert.equal((await prepare(Buffer.alloc(0),'file.pdf')).status,400);
  assert.equal((await prepare(pdf,'file.pdf',{'x-anonymous':'1'})).status,401);
  assert.equal((await prepare(pdf,'file.pdf',{'x-club':'0'})).status,403);
  const manager=await prepare(pdf,'presenze.pdf',{'x-role':'team_manager'});assert.equal(manager.status,201);assert.equal((await get(manager.data.url,{'x-role':'team_manager'})).status,200);
  await pg.exec(`UPDATE players SET jersey_number=14,date_of_birth='2020-03-17',registration_number='001234' WHERE id=101;
    UPDATE club_memberships SET registration_number='008813' WHERE id=1;
    INSERT INTO matches(id,club_id,team_id,opponent,date,home_away,competition) VALUES(980,1,11,'Ospiti test','2027-01-03T10:30:00Z','away','Campionato');
    INSERT INTO call_ups(id,match_id,player_id,status) VALUES(980,980,101,'confirmed'),(981,980,101,'pending'),(982,980,102,'availability');`);
  const lineupUrl='/matches/980/lineup-sheet/pdf';
  const managerHeaders={'x-role':'team_manager','x-user':'1'};
  for(const [headers,status] of [[{'x-role':'team_manager','x-user':'2'},403],[{'x-role':'parent'},403],[{'x-role':'team_manager','x-club':'2'},404],[{'x-anonymous':'1'},401]]) {
    assert.equal((await get(lineupUrl,headers)).status,status);
  }
  const lineup=await get(lineupUrl,managerHeaders);
  assert.equal(lineup.status,200);assert.match(lineup.headers.get('cache-control'),/no-store/);
  const lineupBytes=Buffer.from(await lineup.arrayBuffer()), lineupText=lineupBytes.toString();
  for(const expected of ['DISTINTA GIOCATORI','Squadra ospitante: Ospiti test','001234','008813','17','03','2020','Firma']) assert.ok(lineupText.includes(expected),expected);
  assert.equal(lineupText.split('Child Own').length,2,'Duplicate call-up appears only once');
  assert.ok(!lineupText.includes('Other Peer'),'Availability-only player excluded');
  const lineupDownload=await prepare(lineupBytes,'distinta.pdf',managerHeaders);
  assert.equal(lineupDownload.status,201);assert.deepEqual(Buffer.from(await (await get(lineupDownload.data.downloadUrl,noSession)).arrayBuffer()),lineupBytes);
  if(process.env.FTB_LINEUP_SAMPLE) require('node:fs').writeFileSync(process.env.FTB_LINEUP_SAMPLE,lineupBytes);
  for(let i=0;i<3;i++)assert.equal((await prepare(pdf,`altro-${i}.pdf`)).status,201);
  assert.equal((await get(p.data.url)).status,404,'per-profile cache evicts older exports');
  const last=await prepare(pdf,'scadenza.pdf');const original=Date.now;try{Date.now=()=>original()+11*60_000;assert.equal((await get(last.data.url)).status,404);assert.equal((await get(last.data.downloadUrl,noSession)).status,404);}finally{Date.now=original;}
  console.log('PASS mobile HTTP downloads: exact PDF/XLSX bytes and workbook values, attachment/inline, filename, authentication, role/club/user/child isolation, format checks, manager access, bounded cache and expiry.');
};
