import {test,expect} from '@playwright/test';
for(const role of ['secretary','technical_director'])for(const width of [390,1280])test(`Single tournament import ${role} ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('/scuola-calcio/calendari/11?role='+role+'&phase=tornei');
 await page.locator('summary').filter({hasText:'Importa / esporta'}).click();
 const button=page.getByRole('button',{name:'Carica programma torneo',exact:true});await expect(button).toHaveCount(1);await expect(button).toBeVisible();
 for(const name of ['Carica programma torneo clone','Importazione intelligente interna','Carica immagine torneo','Carica PDF torneo'])await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0);
 const input=page.locator('input[aria-label="Programma torneo PDF o immagine"]');await expect(input).toHaveCount(1);await expect(input).toHaveAttribute('accept',/\.pdf.*image\/\*/);
 const chooserEvent=page.waitForEvent('filechooser');await button.click();const chooser=await chooserEvent;expect(chooser.isMultiple()).toBe(false);expect(await chooser.element().getAttribute('aria-label')).toBe('Programma torneo PDF o immagine');
 await expect(page.getByRole('button',{name:'Crea torneo',exact:true}).first()).toBeVisible();
});
