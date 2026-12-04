import { test, expect } from "@playwright/test";

for(const role of ['secretary','technical_director'])for(const width of [320,390,768,1280]){
  test(`Bulk matches readable ${role} ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto(`/scuola-calcio/programmazione-gare?role=${role}&scenario=bulk-match-layout`);
    await page.getByRole('button',{name:'Seleziona partite',exact:true}).click();
    await expect(page.getByText('0/113 selezionate',{exact:true})).toBeVisible();
    const region=page.getByRole('region',{name:'Elenco partite da selezionare'});
    const checkbox=region.getByRole('checkbox',{name:'Seleziona partita AUDAX RUFINA · squadra ospite numero 1',exact:true});
    await checkbox.check();await expect(page.getByText('1/113 selezionate',{exact:true})).toBeVisible();
    if(width<640){
      await expect(region.getByRole('table')).toHaveCount(0);
      const first=region.getByRole('listitem').first();
      const rect=await first.boundingBox();expect(rect!.width).toBeGreaterThanOrEqual(width-32);expect(rect!.height).toBeLessThan(210);
      await expect(first).toContainText('AUDAX RUFINA');await expect(first).toContainText('Primi Calci 1° anno');
      const source=page.getByRole('region',{name:'Collegamento LND Scuola Calcio'});
      const selectWidth=await source.getByLabel('Fonte salvata').evaluate(el=>el.getBoundingClientRect().width);
      expect(selectWidth).toBeGreaterThanOrEqual(width-36);
      if(role==='secretary' && width===390){
        await page.getByRole('button',{name:'Chiudi selezione partite',exact:true}).scrollIntoViewIfNeeded();
        await page.screenshot({path:'.tools/prelaunch/bulk-matches-mobile.png'});
      }
      await page.setViewportSize({width:1280,height:900});await expect(checkbox).toBeChecked();
      await page.setViewportSize({width,height:900});await expect(checkbox).toBeChecked();
    }else{
      await expect(region.getByRole('table')).toBeVisible();
      const header=region.getByRole('columnheader',{name:'Competizione',exact:true});
      expect((await header.boundingBox())!.height).toBeLessThan(64);
    }
    await page.getByRole('button',{name:'Seleziona tutte',exact:true}).click();await expect(page.getByText('113/113 selezionate',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Deseleziona',exact:true}).click();await expect(page.getByText('0/113 selezionate',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Elimina selezionate',exact:true})).toBeDisabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  });
}
