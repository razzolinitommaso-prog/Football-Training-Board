import {test,expect} from '@playwright/test';
for(const width of [320,390,768,1280])test(`Members workspace shows only sector and administration cards ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('/workspace/'+encodeURIComponent('Società di collaudo')+'?role=anonymous');
 const parents=page.getByRole('link',{name:/Genitori.*Presenze/});await expect(parents).toHaveCount(0);
 await expect(page.getByRole('link',{name:/Dirigenti.*Convocazioni/})).toHaveCount(0);
 const cards=page.locator('a').filter({has:page.locator('h3')});await expect(cards).toHaveCount(4);
 const boxes=await cards.evaluateAll(links=>links.map(link=>{const box=link.getBoundingClientRect();return {width:box.width,height:box.height};}));
 expect(Math.max(...boxes.map(b=>b.height))-Math.min(...boxes.map(b=>b.height))).toBeLessThan(2);
 expect(Math.max(...boxes.map(b=>b.width))-Math.min(...boxes.map(b=>b.width))).toBeLessThan(2);
 await expect(page.getByRole('link',{name:'Accedi come membro',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
});
test('Parent password eye preserves the form value and is independent per field',async({page})=>{
 await page.goto('/accesso-genitori?role=anonymous&clubId=999');const password=page.getByLabel('Password o chiave personale',{exact:true});
 await password.fill('SAMPLE-secret');await expect(password).toHaveAttribute('type','password');
 await page.getByRole('button',{name:'Mostra password',exact:true}).click();await expect(password).toHaveAttribute('type','text');await expect(password).toHaveValue('SAMPLE-secret');
 await page.getByRole('button',{name:'Nascondi password',exact:true}).click();await expect(password).toHaveAttribute('type','password');
 await expect(page.getByRole('link',{name:'Accedi con i codici della società'})).toHaveAttribute('href','/parent/login?clubId=999');
});

test('DT can remove a rule, select no rule and add it again',async({page})=>{
 page.on('dialog',dialog=>dialog.accept());
 await page.goto('/dashboard?role=technical_director&scenario=rules-edit');
 const card=page.locator('section').filter({has:page.getByRole('heading',{name:'Regole convocazioni',exact:true})});
 await card.getByRole('button',{name:'Elimina regola',exact:true}).click();await expect(card).toContainText('Nessuna regola');
 await card.getByRole('button',{name:'Imposta regola',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'Nessuna regola',exact:true}).click();await expect(dialog).toHaveCount(0);
 await card.getByRole('button',{name:'Imposta regola',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Vedi anteprima',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Salva regola',exact:true}).click();
 await expect(card.getByRole('button',{name:'Elimina regola',exact:true})).toBeVisible();
});

test('New password and confirmation have independent eye controls',async({page})=>{
 await page.goto('/attiva-accesso?role=anonymous&scenario=activation-eye#test-token');
 const password=page.getByLabel('Scegli una password',{exact:true}),confirm=page.getByLabel('Conferma password',{exact:true});
 await password.fill('New-secret123');await confirm.fill('New-secret123');
 await page.getByRole('button',{name:'Mostra password',exact:true}).first().click();
 await expect(password).toHaveAttribute('type','text');await expect(confirm).toHaveAttribute('type','password');
 await page.getByRole('button',{name:'Mostra password',exact:true}).click();await expect(confirm).toHaveAttribute('type','text');
 await expect(password).toHaveValue('New-secret123');await expect(confirm).toHaveValue('New-secret123');
});

for(const sector of ['scuola-calcio','settore-giovanile','prima-squadra'])test(`Manager entry remains inside ${sector}`,async({page})=>{
 await page.goto('/workspace/'+encodeURIComponent('Società di collaudo')+'/'+sector+'?role=anonymous');
 await page.getByRole('heading',{name:'Area Dirigenti',exact:true}).click();
 await expect(page).toHaveURL(/\/dirigenti\/login\?/);
 const url=new URL(page.url());expect(url.searchParams.get('section')).toBe(sector);expect(url.searchParams.get('area')).toBe('manager');expect(url.searchParams.get('clubId')).toBe('999');
});