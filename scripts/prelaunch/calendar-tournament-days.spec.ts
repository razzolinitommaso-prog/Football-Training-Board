import { test, expect } from '@playwright/test';
test('Tournament appears only on actual dates, once per day, across years', async ({page}) => {
  await page.clock.install({time:new Date('2026-12-01T10:00:00')});
  await page.setViewportSize({width:900,height:1000});
  await page.goto('/dashboard?role=coach&scenario=calendar-tournament-days');
  const day = (label:string) => page.locator(`button[title="${label}"]`).locator('..');
  for(const date of ['19 dicembre 2026','20 dicembre 2026','2 gennaio 2027','3 gennaio 2027'])
    await expect(day('Apri '+date).getByRole('button',{name:/Tutto il giorno.*Torneo/})).toHaveCount(1);
  for(const date of ['18 dicembre 2026','21 dicembre 2026','25 dicembre 2026','1 gennaio 2027'])
    await expect(day('Apri '+date).getByRole('button',{name:/Tutto il giorno.*Torneo/})).toHaveCount(0);
  const entry=day('Apri 19 dicembre 2026').getByRole('button',{name:/Tutto il giorno.*Torneo/});
  await expect(entry).toContainText('Torneo di Natale e Capodanno Dicomano');
  expect(await entry.locator('span').last().evaluate(el=>getComputedStyle(el).whiteSpace)).toBe('normal');
  await page.screenshot({path:'.tools/prelaunch/calendar-tournament-days.png',fullPage:true});
  await page.getByRole('button',{name:'Mese successivo',exact:true}).click();
  await expect(day('Apri 2 gennaio 2027').getByRole('button',{name:/Tutto il giorno.*Torneo/})).toHaveCount(1);
  await expect(day('Apri 4 gennaio 2027').getByRole('button',{name:/Tutto il giorno.*Torneo/})).toHaveCount(0);
});
test('Mobile selected day shows full tournament name without horizontal overflow',async({page})=>{
  await page.clock.install({time:new Date('2026-12-01T10:00:00')});await page.setViewportSize({width:390,height:844});
  await page.goto('/dashboard?role=coach&scenario=calendar-tournament-days');
  await page.getByRole('button',{name:/^19 dicembre 2026, altri impegni$/}).click();
  await expect(page.getByRole('button',{name:/Tutto il giorno.*Torneo.*Dicomano/}).filter({visible:true})).toHaveCount(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
  await page.screenshot({path:'.tools/prelaunch/calendar-tournament-mobile.png',fullPage:true});
});


test('Tournament lineups survive navigation and are sent with publication',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  await page.goto('/calendari/11?role=coach&openMatchId=990&scenario=calendar-tournament-days');
  await page.addStyleTag({content:'[data-prelaunch-tools]{display:none!important}'});
  await page.getByRole('button',{name:'Schieramenti',exact:true}).click();
  await page.locator('summary').filter({hasText:'Avversario del torneo'}).first().click();
  await page.getByRole('button',{name:/frazione 1: Riserva/}).click();
  await page.getByRole('button',{name:'Convocati',exact:true}).click();
  await page.getByRole('button',{name:'Schieramenti',exact:true}).click();
  await page.locator('summary').filter({hasText:'Avversario del torneo'}).first().click();
  await expect(page.getByRole('button',{name:/frazione 1: Titolare/})).toBeVisible();
  await page.reload();
  await page.getByRole('button',{name:'Schieramenti',exact:true}).click();
  await page.locator('summary').filter({hasText:'Avversario del torneo'}).first().click();
  await expect(page.getByRole('button',{name:/frazione 1: Titolare/})).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Pubblica convocazione',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture-tournament-payload')||'{}').games?.[0]?.fractions)).toEqual([[101]]);
});
