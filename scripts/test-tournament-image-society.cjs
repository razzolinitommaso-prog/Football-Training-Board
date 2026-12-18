// Real OCR + browser canvas + actual society-choice UI. Optional local image is never committed or uploaded.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'),app=path.join(root,'artifacts/football-training-board'),web=createRequire(path.join(app,'package.json'));
const image=process.argv[2];if(!image)throw Error('Usage: node scripts/test-tournament-image-society.cjs <programme.jpg>');
const browserOcr=process.argv.includes('--browser-ocr');
// Test-only PDF wrapper retaining the supplied JPEG's real dimensions.
function scannedPdf(){
  const jpeg=fs.readFileSync(image);let width=0,height=0;
  for(let offset=2;offset<jpeg.length-9;){const marker=jpeg[offset+1],length=jpeg.readUInt16BE(offset+2);if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){height=jpeg.readUInt16BE(offset+5);width=jpeg.readUInt16BE(offset+7);break;}if(length<2)break;offset+=length+2;}
  if(!width||!height)throw Error('JPEG dimensions unavailable');
  const content=Buffer.from(`q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`);
  const objects=[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,Buffer.from('\nendstream')]),Buffer.concat([Buffer.from('<< /Length '+content.length+' >>\nstream\n'),content,Buffer.from('\nendstream')])];
  const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[0];let length=chunks[0].length;
  objects.forEach((object,i)=>{offsets.push(length);const chunk=Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),object,Buffer.from('\nendobj\n')]);chunks.push(chunk);length+=chunk.length;});
  chunks.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF`));return Buffer.concat(chunks);
}
(async()=>{
  const dir=path.join(root,'.tools/tournament-image-society');fs.mkdirSync(dir,{recursive:true});
  const tessDir=path.dirname(web.resolve('tesseract.js/package.json'));
  const coreDir=path.dirname(createRequire(path.join(tessDir,'package.json')).resolve('tesseract.js-core/package.json'));
  const worker=browserOcr?null:await web('tesseract.js').createWorker('ita',1,{cachePath:path.join(root,'.tools/ocr')});
  let browser,server;
  try {
    const entry=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{parseTournamentImageFile,parseMatchCalendarPdfFile}from'./src/lib/match-calendar-pdf';import{useTournamentSocietyChoice}from'./src/components/calendar/use-tournament-society-choice';import{tournamentSocietyChoices}from'./src/lib/tournament-society-choice';import{TournamentGroupedCards}from'./src/pages/calendari/tournament-grouped-cards';
      function Demo(){const c=useTournamentSocietyChoice();const[result,setResult]=useState(null);const competition="Torneo: WhatsApp Image 2026-12-03";const noop=()=>{};async function load(pdf=false){window.selected=null;window.parsed=null;window.failure=null;const b=await(await fetch(pdf?'/pdf':'/image')).arrayBuffer();const p=await (pdf?parseMatchCalendarPdfFile:parseTournamentImageFile)(new File([b],pdf?'WhatsApp Image 2026-05-03.pdf':'WhatsApp Image 2026-05-03.jpg',{type:pdf?'application/pdf':'image/jpeg',lastModified:Date.parse('2026-12-03')}),{clubName:'ASD FORTIS JUVENTUS 1909',documentMode:'tournament',unifiedTournamentProgram:true,fallbackDateIso:'2026-12-19T15:00:00+01:00'});window.parsed=p;window.choices=tournamentSocietyChoices(p);window.before=JSON.stringify(p);window.selected=await c.choose(p,competition);if(window.selected)setResult(window.selected);}return <><button onClick={()=>load().catch(e=>window.failure=String(e))}>Carica programma torneo</button><button onClick={()=>load(true).catch(e=>window.failure=String(e))}>Leggi versione PDF</button><button onClick={async()=>{window.selected=await c.choose(window.parsed,'Torneo: Winter Cup');}}>Riapri scelta</button>{c.dialog}{result&&<TournamentGroupedCards groups={[{competition,matches:result.recognized.map((r,i)=>({...r,id:i+1,competition}))}]} clubLabel="ASD FORTIS JUVENTUS 1909" programSelection={{}} onProgramChange={noop} canUploadDocuments={false} canManageTournament={false} canEditTournamentScores={false} attachmentsByCompetition={{}} programsByCompetition={{[competition]:result.tournamentProgram}} scoresByCompetition={{}} pointsRulesByCompetition={{}} finalsRulesByCompetition={{}} onEditTournament={noop} onDeleteTournament={noop} onLocalDocumentSelected={noop} onDocumentRename={noop} onTournamentScoreChange={noop} onTournamentPointsRuleChange={noop} onTournamentFinalsRuleChange={noop} onTournamentProgramEntryChange={noop} onTournamentProgramGroupsChange={noop}/>}</>};createRoot(document.getElementById('root')).render(<Demo/>);`;
    await createRequire(web.resolve('vite'))('esbuild').build({stdin:{contents:entry,resolveDir:app,loader:'tsx'},bundle:true,format:'esm',platform:'browser',jsx:'automatic',external:['/tesseract.esm.min.js'],alias:{'@':path.join(app,'src')},define:{'import.meta.env':'{"DEV":false,"BASE_URL":"/"}'},outfile:path.join(dir,'bundle.js'),plugins:[{name:'local-ocr',setup(b){
      b.onResolve({filter:/^tesseract.js$/},()=>({path:'ocr',namespace:'ocr'}));b.onLoad({filter:/.*/,namespace:'ocr'},()=>({contents:browserOcr?`import tess from'/tesseract.esm.min.js';export const createWorker=async()=>{const worker=await tess.createWorker('ita',1,{workerPath:location.origin+'/worker.min.js',corePath:location.origin+'/core',langPath:location.origin+'/lang',gzip:false});const recognize=worker.recognize.bind(worker);worker.recognize=async(...args)=>{const result=await recognize(...args);(window.__ocrRuns??=[]).push(result.data);return result;};return worker;};`:`export async function createWorker(){return {recognize:async image=>{const r=await fetch('/ocr',{method:'POST',body:image});if(!r.ok)throw Error('Local OCR failed');return r.json();},terminate:async()=>{}}}`,loader:'js'}));
      b.onResolve({filter:/pdf\.worker\.mjs\?url$/},()=>({path:'worker',namespace:'pdfworker'}));b.onLoad({filter:/.*/,namespace:'pdfworker'},()=>({contents:'export default "/worker.mjs";',loader:'js'}));
    }}]});
    fs.copyFileSync(web.resolve('pdfjs-dist/build/pdf.worker.mjs'),path.join(dir,'worker.mjs'));
    const assets=path.join(app,'dist/public/assets');fs.copyFileSync(path.join(assets,fs.readdirSync(assets).find(f=>f.endsWith('.css'))),path.join(dir,'style.css'));
    server=http.createServer(async(req,res)=>{try{
      if(['/tesseract.esm.min.js','/worker.min.js'].includes(req.url)){res.setHeader('Content-Type','application/javascript');res.end(fs.readFileSync(path.join(tessDir,'dist',req.url.slice(1))));return;}
      if(req.url.startsWith('/core/')&&/^[a-z0-9.-]+$/.test(req.url.slice(6))){res.setHeader('Content-Type',req.url.endsWith('.wasm')?'application/wasm':'application/javascript');res.end(fs.readFileSync(path.join(coreDir,req.url.slice(6))));return;}
      if(req.url==='/lang/ita.traineddata'){res.end(fs.readFileSync(path.join(root,'.tools/ocr/ita.traineddata')));return;}
      if(req.url==='/ocr'){const chunks=[];for await(const chunk of req)chunks.push(chunk);const url=Buffer.concat(chunks).toString();const {data}=await worker.recognize(Buffer.from(url.split(',')[1],'base64'),{},{text:true,blocks:true});const lines=(data.blocks??[]).flatMap(b=>(b.paragraphs??[]).flatMap(p=>p.lines??[])).map(l=>({text:l.text,bbox:l.bbox,words:(l.words??[]).map(w=>({text:w.text,bbox:w.bbox}))}));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:{text:data.text,lines}}));return;}
      if(req.url==='/image'){res.setHeader('Content-Type','image/jpeg');res.end(fs.readFileSync(image));return;}
      if(req.url==='/pdf'){res.setHeader('Content-Type','application/pdf');res.end(process.env.FTB_TOURNAMENT_PDF?fs.readFileSync(process.env.FTB_TOURNAMENT_PDF):scannedPdf());return;}
      const file={'/bundle.js':'bundle.js','/worker.mjs':'worker.mjs','/style.css':'style.css'}[req.url];res.setHeader('Content-Type',file?.endsWith('.css')?'text/css':file?'application/javascript':'text/html');res.end(file?fs.readFileSync(path.join(dir,file)):'<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/bundle.js"></script>');
    }catch(error){res.writeHead(500).end(String(error));}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const {chromium}=require('@playwright/test');browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Europe/Rome'});
    await page.goto('http://127.0.0.1:'+server.address().port);
    if(process.env.FTB_TOURNAMENT_PDF_ONLY){
      const reference=JSON.parse(fs.readFileSync(path.join(dir,'results.json'),'utf8')).parsed;
      await page.getByRole('button',{name:'Leggi versione PDF'}).click();
      await page.waitForFunction(()=>window.parsed||window.failure,null,{timeout:240000});
      const result=await page.evaluate(()=>({parsed:window.parsed,failure:window.failure,ocr:window.__ocrRuns}));
      fs.writeFileSync(path.join(dir,'pdf-results.json'),JSON.stringify(result,null,2));
      assert.equal(result.failure,null);assert.equal(result.parsed.tournamentProgram.length,28,JSON.stringify(result.parsed.readingReview));
      const key=row=>JSON.stringify([row.date,row.homeTeam,row.awayTeam,row.group]);
      assert.deepEqual(result.parsed.tournamentProgram.map(key).sort(),reference.tournamentProgram.map(key).sort());
      console.log("PASS actual PDF: 28 exact fixtures, fields and kickoff times.");return;
    }
    await page.getByRole('button',{name:'Carica programma torneo',exact:true}).click();
    await page.getByRole('dialog',{name:'Quale squadra è la nostra?'}).waitFor({timeout:90000});
    const data=await page.evaluate(()=>({parsed:window.parsed,choices:window.choices,failure:window.failure,ocr:window.__ocrRuns}));assert.equal(data.failure,null);fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(data,null,2));
    assert.equal(data.parsed.tournamentProgram.length,28);assert.equal(data.choices.length,8);assert.equal(data.parsed.recognized.length,0);
    assert.equal(data.choices.find(c=>c.name==='BORGO SAN LORENZO').games,7);
    assert.equal(await page.getByRole('dialog').evaluate(el=>el.scrollWidth>el.clientWidth),false,'Mobile society picker must not overflow');
    await page.screenshot({path:path.join(dir,'society-picker-mobile.png'),fullPage:true});
    await page.getByRole('radio',{name:/BORGO SAN LORENZO/}).check();await page.getByRole('button',{name:'Applica e mostra le partite'}).click();await page.waitForFunction(()=>window.selected?.recognized.length===7);
    const selected=await page.evaluate(()=>({selected:window.selected,unchanged:JSON.stringify(window.parsed)===window.before}));assert.equal(selected.unchanged,true);assert.equal(selected.selected.tournamentProgram.length,28);
    assert.deepEqual(selected.selected.recognized.map(r=>r.opponent),['FIGLINE 1965','MOLINENSE','RIGNANO CALCIO','SESTESE','AUDAX RUFINA','FIRENZE SUD','SCANDICCI']);
    assert.deepEqual(selected.selected.recognized.map(r=>r.homeAway),['away','home','away','home','home','away','home']);
    assert.deepEqual(selected.selected.recognized.map(r=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'}).format(new Date(r.date))),['15:00','15:15','15:30','15:45','16:00','16:15','16:30']);
    await page.getByRole('button',{name:'Mostra eventi torneo',exact:true}).click();
    const cardText=await page.locator('body').innerText();
    for(const wrong of ['Empoli','Gavinana','Policras','Romaiano','Leoni di Maremma','Pecciolese'])assert.equal(cardText.includes(wrong),false,'Never replace WhatsApp programmes with another tournament: '+wrong);
    for(const club of ['AUDAX RUFINA','BORGO SAN LORENZO','FIGLINE 1965','FIRENZE SUD','MOLINENSE','RIGNANO CALCIO','SCANDICCI','SESTESE'])assert.ok(cardText.includes(club),'Full tournament card retains '+club);
    await page.getByRole('button',{name:'Riapri scelta'}).click();await page.getByRole('button',{name:'Annulla',exact:true}).click();await page.waitForFunction(()=>window.selected===null);
    await page.setViewportSize({width:1280,height:900});await page.getByRole('button',{name:'Riapri scelta'}).click();assert.equal(await page.getByRole('radio').count(),8);await page.getByRole('button',{name:'Annulla',exact:true}).click();
    await page.getByRole('button',{name:'Leggi versione PDF'}).click();await page.waitForFunction(()=>window.parsed||window.failure,null,{timeout:240000});
    const pdfOutcome=await page.evaluate(()=>({parsed:window.parsed,failure:window.failure,ocr:window.__ocrRuns}));
    fs.writeFileSync(path.join(dir,'pdf-results.json'),JSON.stringify(pdfOutcome,null,2));
    assert.equal(pdfOutcome.failure,null);assert.equal(pdfOutcome.parsed?.tournamentProgram?.length,28,JSON.stringify(pdfOutcome.parsed?.readingReview));
    await page.getByRole('dialog',{name:'Quale squadra è la nostra?'}).waitFor({timeout:15000});
    fs.writeFileSync(path.join(dir,'pdf-results.json'),JSON.stringify(await page.evaluate(()=>({parsed:window.parsed,ocr:window.__ocrRuns})),null,2));assert.equal(await page.evaluate(()=>window.parsed.tournamentProgram.length),28);assert.equal(await page.getByRole('radio').count(),8);
    const fixtureKey=row=>JSON.stringify([row.date,row.homeTeam,row.awayTeam,row.group]);
    const pdfProgram=await page.evaluate(()=>window.parsed.tournamentProgram);
    assert.deepEqual(pdfProgram.map(fixtureKey).sort(),data.parsed.tournamentProgram.map(fixtureKey).sort(),'Every PDF fixture, field and kickoff must match the JPEG');
    await page.getByRole('radio',{name:/BORGO SAN LORENZO/}).check();await page.getByRole('button',{name:'Applica e mostra le partite'}).click();await page.waitForFunction(()=>window.selected?.recognized.length===7);
    assert.deepEqual(await page.evaluate(()=>window.selected.recognized.map(r=>[r.opponent,r.homeAway,r.date])),selected.selected.recognized.map(r=>[r.opponent,r.homeAway,r.date]));
    console.log('PASS '+(browserOcr?'browser WASM':'Node')+' actual image and scanned-PDF OCR: 28 games, 8 clubs, Borgo 7 complete opponents/times/sides; real mobile/desktop choice, cancellation, no mutation or production writes.');
  }finally{await browser?.close();await worker?.terminate();if(server)await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
