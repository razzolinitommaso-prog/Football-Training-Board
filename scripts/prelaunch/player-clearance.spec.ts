import { test, expect } from "@playwright/test";

for(const width of [390,1280]){
  test(`Nullaosta dates and return ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto('/season-transition?role=technical_director&scenario=player-clearance');
    await page.getByText('Atleta Nullaosta',{exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Atleta Nullaosta'});
    await dialog.getByRole('button',{name:/Ceduto con nullaosta/}).click();
    await dialog.getByLabel('Inizio nullaosta',{exact:true}).fill('2026-11-17');
    await expect(dialog.getByLabel('Scadenza nullaosta',{exact:true})).toHaveValue('2026-12-01');
    await dialog.getByLabel('Scadenza nullaosta',{exact:true}).fill('2026-11-16');
    await expect(dialog.getByRole('button',{name:'Salva',exact:true})).toBeDisabled();
    await dialog.getByLabel('Scadenza nullaosta',{exact:true}).fill('2026-12-03');
    expect(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false);
    await dialog.getByRole('button',{name:'Salva',exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Stato aggiornato',{exact:true})).toBeVisible();
    await expect(page.getByText(/Nullaosta scaduto/)).toBeVisible();
    await page.getByText('Atleta Nullaosta',{exact:true}).click();
    await expect(dialog.getByLabel('Inizio nullaosta',{exact:true})).toHaveValue('2026-11-17');
    await expect(dialog.getByLabel('Scadenza nullaosta',{exact:true})).toHaveValue('2026-12-03');
    await dialog.getByRole('button',{name:/Riconfermato/}).click();
    await dialog.getByRole('button',{name:'Salva',exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/Nullaosta scaduto/)).toHaveCount(0);
  });
}
