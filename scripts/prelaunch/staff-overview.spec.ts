import {test,expect} from '@playwright/test';
for(const [width,narrow] of [[320,false],[390,false],[768,false],[1280,false],[1280,true]] as const)test(`Staff overview wraps at ${width}px${narrow?' in a narrow container':''}`,async({page})=>{
  await page.clock.install({time:new Date('2026-11-29T12:00:00Z')});await page.setViewportSize({width,height:1000});await page.goto('/__staff-overview'+(narrow?'?narrow=1':''));
  const overview=page.getByRole('region',{name:'Quadro annata e staff'});
  for(const [label,value] of [['Sedute registrate','5'],['Complete','2'],['Da completare','1'],['Da impostare','1']])await expect(overview.getByText(label,{exact:true}).locator('..')).toContainText(value);
  await expect(overview.getByText('2 annate · 2 membri distinti',{exact:true})).toBeVisible();await expect(overview.getByText('4 incarichi',{exact:true})).toBeVisible();
  await expect(overview.getByText('1 / 4',{exact:true})).toBeVisible();
  const first=overview.locator('details').filter({has:page.getByText('Allievi A',{exact:true})});
  await expect(first.getByText('Alessandro Preparatore',{exact:true})).toBeVisible();
  const school=overview.locator('details').filter({has:page.getByText('Primi Calci 1° anno con denominazione molto lunga',{exact:true})});await school.locator('summary').click();
  await expect(school.getByText('Alessandro Preparatore',{exact:true})).toHaveCount(1);await expect(school.getByText('Preparatore · Collaboratore',{exact:true})).toBeVisible();
  await overview.getByText('Linee guida, direttive e valutazioni',{exact:true}).click();
  expect(await overview.getByText('1',{exact:true}).count()).toBeGreaterThan(0);
  await expect(overview.getByText(/Lettura e seguito non tracciati/)).toBeVisible();
  const overflow=await overview.evaluate(root=>Array.from(root.querySelectorAll('*')).filter(el=>{const r=el.getBoundingClientRect(),p=root.getBoundingClientRect();return r.width>0&&(r.right>p.right+2||r.left<p.left-2);}).map(el=>el.tagName));expect(overflow).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  if(width===390&&!narrow)await overview.screenshot({path:'.tools/prelaunch/staff-overview-mobile.png'});
});
test('Existing period filters and invalid period remain effective',async({page})=>{
  await page.clock.install({time:new Date('2026-11-29T12:00:00Z')});await page.goto('/__staff-overview');await page.getByLabel('Dal',{exact:true}).fill('2027-01-01');await expect(page.getByText('0 / 0',{exact:true})).toBeVisible();await page.getByLabel('Al',{exact:true}).fill('2026-12-31');await expect(page.getByRole('alert')).toContainText('La data iniziale deve precedere quella finale.');
});
for(const state of ['loading','error'])test(`Staff overview keeps ${state} state`,async({page})=>{await page.goto('/__staff-overview?state='+state);await expect(page.getByText(state==='loading'?'Caricamento staff e valutazioni…':'Staff e valutazioni non disponibili. Riprova ricaricando la pagina.',{exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Staff per annata',exact:true})).toHaveCount(0);});
