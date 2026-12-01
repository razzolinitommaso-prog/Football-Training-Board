import {test,expect} from '@playwright/test';
async function openParents(page:any,scenario='home-parent'){
  await page.goto('/login-club?role=anonymous&scenario='+scenario);await page.getByRole('button',{name:'Genitori',exact:true}).click();
}
async function credentials(page:any){await page.getByLabel('Nome Club',{exact:true}).fill('Società di collaudo');await page.getByLabel('E-mail',{exact:true}).fill('genitore@example.test');await page.getByLabel('Password personale',{exact:true}).fill('KEY123');}
for(const width of [320,390,1280])test(`Home preserves dark appearance and switches only fields ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:1000});await page.goto('/login-club?role=anonymous&scenario=home-parent');
  await expect(page.getByRole('button',{name:'Membri',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.getByLabel('Codice di Accesso Club',{exact:true})).toBeVisible();
  const background=await page.locator('.mobile-safe-screen').evaluate(element=>getComputedStyle(element).backgroundColor);expect(background).toBe('rgb(8, 13, 24)');
  await page.getByRole('button',{name:'Genitori',exact:true}).click();await expect(page.getByLabel('Codice di Accesso Club',{exact:true})).toHaveCount(0);
  await credentials(page);await page.getByRole('button',{name:'Mostra password',exact:true}).click();await expect(page.getByLabel('Password personale',{exact:true})).toHaveAttribute('type','text');await page.getByRole('button',{name:'Nascondi password',exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  if(width===390)await page.screenshot({path:'.tools/prelaunch/home-parent-entry-mobile.png',fullPage:true});
});
for(const initial of [false,true])test(`Home parent login uses chosen club and ${initial?'requires first setup':'opens dashboard'}`,async({page})=>{
  await openParents(page,initial?'home-parent-initial':'home-parent');await credentials(page);
  const sent=page.waitForFunction(()=>localStorage.getItem('ftb-workspace-club-id')==='999');
  await page.getByRole('button',{name:'Accedi come genitore',exact:true}).click();await sent;
  await expect(page).toHaveURL(initial?/\/parent\/access$/:/\/parent-dashboard$/);
});
test('Ambiguous clubs require an explicit choice',async({page})=>{
  await openParents(page,'home-parent-ambiguous');await credentials(page);await page.getByRole('button',{name:'Accedi come genitore',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('più società');const select=page.getByLabel('Seleziona società',{exact:true});await expect(select).toBeVisible();
  await select.selectOption('1000');await page.getByLabel('Nome Club',{exact:true}).fill('Nuovo nome');await expect(select).toHaveCount(0);
});
test('First access opens the existing three-code form',async({page})=>{
  await openParents(page);await page.getByLabel('Nome Club',{exact:true}).fill('Società di collaudo');await page.getByRole('button',{name:'Primo accesso? Accedi con i codici della società',exact:true}).click();
  await expect(page).toHaveURL(/\/parent\/login\?clubId=999$/);await expect(page.getByText('Codice Club',{exact:true})).toBeVisible();await expect(page.getByText('Codice Genitori',{exact:true})).toBeVisible();await expect(page.getByText('Codice Delegato',{exact:true})).toBeVisible();
});
test('Parent errors remain visible and company is mandatory',async({page})=>{
  await openParents(page,'home-parent-error');await page.getByLabel('E-mail',{exact:true}).fill('genitore@example.test');await page.getByLabel('Password personale',{exact:true}).fill('KEY123');await page.getByRole('button',{name:'Accedi come genitore',exact:true}).click();await expect(page.getByRole('alert')).toContainText('società di riferimento');
  await page.getByLabel('Nome Club',{exact:true}).fill('Società di collaudo');await page.getByRole('button',{name:'Accedi come genitore',exact:true}).click();await expect(page.getByRole('alert')).toContainText('E-mail o password non valide.');
});
test('Members keep the existing club-code workspace route',async({page})=>{
  await page.goto('/login-club?role=anonymous&scenario=home-parent');await page.getByLabel('Nome Club',{exact:true}).fill('Società di collaudo');await page.getByLabel('Codice di Accesso Club',{exact:true}).fill('5124');await page.getByRole('button',{name:'Entra nel Workspace',exact:true}).click();await expect(page).toHaveURL(/\/workspace\//);
});
