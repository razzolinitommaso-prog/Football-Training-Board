import {test,expect} from '@playwright/test';
for(const role of ['admin','presidente','director','secretary','technical_director','coach','fitness_coach','warehouse_keeper'])test(`No society switcher for ${role}`,async({page})=>{
 await page.goto('/dashboard?role='+role);
 await expect(page.locator('main')).toBeVisible();
 await expect(page.getByRole('button',{name:'Società e incarichi',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:/Società di collaudo.* · /})).toHaveCount(0);
});
