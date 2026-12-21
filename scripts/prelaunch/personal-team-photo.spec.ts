import {test,expect} from "@playwright/test";

test.use({viewport:{width:390,height:900}});

test("The parent sees the active child's team photo in the dashboard and team roster",async({page})=>{
  await page.goto("/parent-dashboard?role=parent&scenario=personal-team-photo");
  const photo=page.getByRole("button",{name:/Ingrandisci foto di Primi Calci/});
  await expect(photo).toBeVisible();
  await expect(page.getByRole("button",{name:"Modifica foto"})).toHaveCount(0);
  await expect(page.getByRole("link",{name:/Squadra ·|Squadra 1/})).toBeVisible();
  await page.getByRole("link",{name:"Primi Calci 1° anno · Squadra con nome esteso"}).click();
  await expect(page).toHaveURL(/\/parent\/children/);
  await expect(photo).toBeVisible();
  await page.getByRole("link",{name:/Info squadra/}).click();
  await expect(photo).toBeVisible();
});

test("The team manager sees the assigned team cover in the dashboard and team roster",async({page})=>{
  await page.goto("/dirigenti?role=team_manager&scenario=personal-team-photo");
  const photo=page.getByRole("button",{name:/Ingrandisci foto di Primi Calci/});
  await expect(photo).toBeVisible();
  await expect(page.getByRole("button",{name:"Modifica foto"})).toBeVisible();
  await page.getByRole("link",{name:"Primi Calci 1° anno · Squadra con nome esteso"}).click();
  await expect(page).toHaveURL(/\/dirigenti\/squadra\?teamId=11/);
  await expect(photo).toBeVisible();
});

test("A parent dashboard without a picture keeps the existing team shortcut",async({page})=>{
  await page.goto("/parent-dashboard?role=parent&scenario=personal-team-no-photo");
  await expect(page.getByRole("link",{name:/Squadra 1/})).toBeVisible();
  await expect(page.getByRole("button",{name:/Ingrandisci foto/})).toHaveCount(0);
});
