import {test,expect} from '@playwright/test';
import fs from 'node:fs/promises';
test.use({viewport:{width:390,height:844},userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'});
for(const workspace of [false,true])test(`Mobile callup authenticated download: ${workspace?'match workspace':'callups list'}`,async({page,request})=>{
  await page.addInitScript(()=>localStorage.setItem('ftb-auth-token','synthetic-callup-token'));
  await page.route('**/api/matches/901/callups/pdf?**',async route=>{
    expect(route.request().headers().authorization).toBe('Bearer synthetic-callup-token');
    await route.fulfill({contentType:'application/pdf',body:Buffer.from('%PDF-1.4\n% synthetic callup fixture\n%%EOF')});
  });
  await page.goto(workspace?'/scuola-calcio/calendari/11?role=coach&scenario=callup-download&openMatchId=901&matchView=convocati':'/scuola-calcio/training/convocazioni?role=coach&scenario=callup-download');
  if(!workspace)await page.getByText('Apri dettaglio',{exact:true}).click();
  const upload=page.waitForRequest(r=>r.url().endsWith('/api/export-downloads')&&r.method()==='POST');
  await page.getByRole('button',{name:workspace?'Export convocazione':'Export PDF',exact:true}).click();
  expect((await upload).headers().authorization).toBe('Bearer synthetic-callup-token');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:workspace?'Scarica':'Scarica PDF',exact:true}).click();
  const file=await download;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  expect((await fs.readFile((await file.path())!)).subarray(0,5).toString()).toBe('%PDF-');
  if(!workspace){
    const previewRequest=page.context().waitForEvent('request',{predicate:r=>r.url().includes('/api/export-downloads/')&&r.url().includes('disposition=inline')});
    await page.getByRole('button',{name:'Apri PDF',exact:true}).click();
    const preview=await previewRequest;
    expect(preview.url()).not.toContain('synthetic-callup-token');
    expect(preview.headers().authorization).toBeUndefined();
    const response=await request.get(preview.url());expect(response.status()).toBe(200);
    expect(response.headers()['content-disposition']).toMatch(/^inline;/);
  }
});
test('Expired callup session reports an error without a ready download',async({page})=>{
  await page.route('**/api/matches/901/callups/pdf?**',route=>route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:'Not authenticated'})}));
  await page.goto('/scuola-calcio/training/convocazioni?role=coach&scenario=callup-download');
  await page.getByText('Apri dettaglio',{exact:true}).click();
  await page.getByRole('button',{name:'Export PDF',exact:true}).click();
  await expect(page.getByText('Sessione scaduta: accedi nuovamente e ripeti l’esportazione.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Scarica PDF',exact:true})).toHaveCount(0);
});

test('Mobile lineup sheet is downloaded from pre-match notes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ftb-auth-token', 'synthetic-lineup-token'));
  await page.route('**/api/matches/901/lineup-sheet/pdf', route => {
    expect(route.request().headers().authorization).toBe('Bearer synthetic-lineup-token');
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON().logo).toMatch(/^ffd8[0-9a-f]+ffd9$/);
    return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n% synthetic lineup sheet\n%%EOF' });
  });
  await page.goto('/scuola-calcio/calendari/11?role=coach&scenario=callup-download&openMatchId=901&matchView=gara');
  await expect(page.getByText('Note pre-partita', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Scarica distinta PDF', exact: true }).click();
  const link = page.getByRole('status', { name: 'Download esportazione' }).getByRole('link', { name: 'Scarica PDF', exact: true });
  await expect(link).toHaveAttribute('href', /ticket=/);
  const result = page.waitForEvent('download');
  await link.click();
  expect((await result).suggestedFilename()).toBe('partita-901-distinta.pdf');
});
