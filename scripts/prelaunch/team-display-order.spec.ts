import {test,expect} from '@playwright/test';
const names=['Piccoli Amici','Primi Calci 1° anno','Primi Calci 2° anno','Pulcini 1° anno','Pulcini 2° anno','Esordienti 1° anno','Esordienti 2° anno'];
for(const width of [390,1280])test(`Category before year in teams and shared selector ${width}px`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:900});await page.goto('/teams?role=admin&scenario=team-display-order');
 await expect(page.locator('h3').filter({hasText:/^(Piccoli Amici|Primi Calci|Pulcini|Esordienti)/})).toHaveText(names);
 const cover=page.locator('section > header').filter({has:page.getByRole('heading',{name:'Piccoli Amici',exact:true})});
 await expect(cover.getByRole('button',{name:'Ingrandisci foto di Piccoli Amici'})).toBeVisible();
 await expect(cover.getByRole('button',{name:'Modifica foto'})).toBeVisible();
 await expect(cover.getByRole('button',{name:'Storico foto'})).toBeVisible();
 await expect(cover.getByText('2026/2027')).toBeVisible();
 const layout=await cover.evaluate(node=>({width:node.clientWidth,scrollWidth:node.scrollWidth,photo:node.querySelector('img[alt^="Foto di squadra"]')?.getBoundingClientRect().width}));
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width+1);
 expect(layout.photo).toBeGreaterThan(0);
 await cover.scrollIntoViewIfNeeded();
 await page.screenshot({path:testInfo.outputPath("team-cover.png")});
 await page.getByRole('combobox',{name:'Annata di lavoro',exact:true}).click();
 await expect(page.getByRole('option')).toHaveText(['Tutte le annate del settore',...names]);
});
