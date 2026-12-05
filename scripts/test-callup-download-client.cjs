const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.resolve('artifacts/football-training-board/src/lib/callup-pdf.ts'),'utf8');
let token='account-a',status=200,type='application/pdf',body='%PDF-1.4 fixture',changeDuringFetch=false,changeDuringPrepare=false,prepared=0,released=0;
const state={exports:{}};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  module:state,exports:state.exports,Blob,Response,Headers,Date,Intl,URL,Error,Promise,
  fetch:async(url,request)=>{
    assert.match(url,/^\/api\/matches\/42\/callups\/pdf\?disposition=attachment&v=\d+$/);assert.ok(!url.includes(token));
    assert.equal(request.credentials,'include');assert.equal(request.headers.get('Authorization'),'Bearer '+token);assert.equal(request.headers.get('Accept'),'application/pdf');
    const response=new Response(body,{status,headers:{'Content-Type':type}});if(changeDuringFetch)token='account-b';return response;
  },
  require:name=>name==='@/lib/api-base'?{withApi:path=>path}:name==='@/lib/auth-token'?{getAuthToken:()=>token,authHeadersFor:(_url,init)=>new Headers({...init.headers,Authorization:'Bearer '+token})}:name==='@/lib/export-download'?{
    prepareExportDownload:async(blob,filename)=>{prepared++;assert.equal(await blob.slice(0,5).text(),'%PDF-');if(changeDuringPrepare)token='account-b';return {url:'/api/export-downloads/'+'a'.repeat(64)+'?ticket='+'b'.repeat(64),filename,previewUrl:'/api/export-downloads/file?ticket=preview'};},
    releaseExport:()=>released++,
  }:(()=>{throw Error(name)})(),
});
(async()=>{
  const prepare=state.exports.prepareServerCallupPdf;
  const artifact=await prepare(42,'convocazione.pdf');assert.equal(prepared,1);assert.match(artifact.url,/ticket=/);assert.ok(!artifact.url.includes('account-a'));
  status=401;type='application/json';body=JSON.stringify({error:'Not authenticated'});await assert.rejects(prepare(42,'c.pdf'),/Sessione scaduta/);assert.equal(prepared,1);
  status=403;body=JSON.stringify({error:'Non autorizzato'});await assert.rejects(prepare(42,'c.pdf'),/Non autorizzato/);
  status=200;type='text/html';body='<html>Login</html>';await assert.rejects(prepare(42,'c.pdf'),/PDF valida/);
  type='application/pdf';body='';await assert.rejects(prepare(42,'c.pdf'),/PDF valida/);
  body='Not a PDF';await assert.rejects(prepare(42,'c.pdf'),/PDF valida/);assert.equal(prepared,1);
  body='%PDF-1.4 fixture';changeDuringFetch=true;await assert.rejects(prepare(42,'c.pdf'),/profilo è cambiato/);assert.equal(prepared,1);
  changeDuringFetch=false;token='account-a';changeDuringPrepare=true;await assert.rejects(prepare(42,'c.pdf'),/profilo è cambiato/);assert.equal(released,1);
  console.log('PASS callup export client: authenticated fetch before ready, authorized file links, 401/403/HTML/empty/invalid PDF rejected, profile changes isolated.');
})().catch(error=>{console.error(error);process.exitCode=1;});
