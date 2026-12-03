import {test,expect} from '@playwright/test';
const names=['Piccoli Amici','Primi Calci 1° anno','Primi Calci 2° anno','Pulcini 1° anno','Pulcini 2° anno','Esordienti 1° anno','Esordienti 2° anno'];
for(const width of [390,1280])test(`Category before year in teams and shared selector ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('/teams?role=admin&scenario=team-display-order');
 await expect(page.locator('h3').filter({hasText:/^(Piccoli Amici|Primi Calci|Pulcini|Esordienti)/})).toHaveText(names);
 await page.getByRole('combobox',{name:'Annata di lavoro',exact:true}).click();
 await expect(page.getByRole('option')).toHaveText(['Tutte le annate del settore',...names]);
});
