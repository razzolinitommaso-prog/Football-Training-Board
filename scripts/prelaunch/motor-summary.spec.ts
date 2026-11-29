import {test,expect} from '@playwright/test';
for(const role of ['admin','presidente','director','technical_director','sporting_director','coach','fitness_coach','athletic_director'])test(`Session measurements visible to ${role}`,async({page})=>{
 await page.goto('/player-performance?view=tests&role='+role+'&scenario=motor-summary&teamId=11&playerFilter=101');
 await expect(page.getByText('Test parziale · 5/9 prove eseguite',{exact:true})).toBeVisible();
 await expect(page.getByText('Nessuna rilevazione singola registrata.',{exact:true})).toHaveCount(0);
 await page.getByText('Risultati del giocatore · 5/9 prove eseguite',{exact:true}).click();
 await expect(page.getByText('Statura: 133 cm',{exact:true})).toBeVisible();
 await expect(page.getByText('Voto registrato: 7/10',{exact:true})).toHaveCount(4);
 await page.getByRole('button',{name:'Consulta',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Giocatore da valutare',exact:true})).toContainText('5/9');
 await expect(page.getByRole('button',{name:'Presenze e valutazioni',exact:true})).toHaveAttribute('aria-pressed','true');
});
