import {test,expect} from '@playwright/test';
for(const width of [320,390,767,1280])test(`Global rotation grid ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('/__rotation-grid?role=coach');
 const region=page.getByRole('region',{name:'Tabella dei minuti, scorribile orizzontalmente'}),table=region.locator('table');
 await expect(table.locator('tbody tr')).toHaveCount(8);
 await expect(table.locator('thead')).toBeVisible();
 const first=table.locator('tbody tr').first(),name=first.getByRole('rowheader'),before=await name.boundingBox();
 const firstButton=first.getByRole('button').first();
 if(width<768){
   expect(await first.evaluate(el=>getComputedStyle(el).display)).toBe('table-row');
   expect(await name.evaluate(el=>getComputedStyle(el).position)).toBe('sticky');
   expect((await firstButton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
   await expect(firstButton).toHaveAttribute('aria-pressed','true');await firstButton.click();await expect(firstButton).toHaveAttribute('aria-pressed','false');
   const overflow=await region.evaluate(el=>el.scrollWidth>el.clientWidth);
   await region.evaluate(el=>el.scrollLeft=el.scrollWidth);
   if(overflow)await expect.poll(()=>region.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
   expect(Math.abs((await name.boundingBox())!.x-before!.x)).toBeLessThan(2);
   const last=first.getByRole('button').last();await expect(last).toBeInViewport();const value=await last.getAttribute('aria-pressed');await last.click();await expect(last).toHaveAttribute('aria-pressed',value==='true'?'false':'true');
   await expect(first.locator('.match-mobile-only')).toContainText('previsti');
 }else{
   expect(await name.evaluate(el=>getComputedStyle(el).position)).toBe('static');
   await expect(table.getByRole('columnheader',{name:'Previsti',exact:true})).toBeVisible();
   await expect(table.getByRole('columnheader',{name:'Tempi eq.',exact:true})).toBeVisible();
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
 await test.info().attach('griglia-schieramenti',{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
});
test('Read-only mobile grid preserves actual and planned minutes',async({page})=>{
 await page.setViewportSize({width:390,height:900});await page.goto('/__rotation-grid?role=coach&readonly=1&single=1&actual=1');
 const table=page.locator('.match-minute-grid');await expect(table.locator('tbody tr')).toHaveCount(1);
 await expect(table.locator('.match-player-cell')).toContainText('previsti');await expect(table.locator('.match-player-cell')).toContainText('Eff.');
 const buttons=table.locator('tbody button');for(let i=0;i<await buttons.count();i++)await expect(buttons.nth(i)).toBeDisabled();
});
