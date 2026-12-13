import {test,expect} from "@playwright/test";
import {inspectLayout} from "./responsive-audit.mjs";
for(const width of [390,1024]) test(`Parent must request an unlock after deadline ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.goto('/parent/matches?role=parent&scenario=late-parent');
  await page.getByText('Disponibilità e dettagli',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Disponibile',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Chiedi lo sblocco'})).toBeDisabled();
  await page.getByLabel('Motivo della modifica straordinaria').fill('Imprevisto familiare');
  await expect(page.getByRole('button',{name:'Chiedi lo sblocco'})).toBeEnabled();
  await page.getByRole('button',{name:'Chiedi lo sblocco'}).click();
  await expect(page.getByRole('status').filter({hasText:'Richiesta in attesa di autorizzazione.'})).toBeVisible();
  const layout=await inspectLayout({playwright:page});expect(layout.renderError).toBe(false);expect(layout.documentWidth).toBeLessThanOrEqual(width+2);
});
