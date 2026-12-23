import { test, expect } from "@playwright/test";

test("Amministrazione e contabilità hides technical navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/dashboard?role=admin");
  await expect(page.getByRole("link", { name: "Cruscotto", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Membri", exact: true })).toBeVisible();
  for (const name of ["Sedute Allenamento", "Convocazioni", "Stazioni", "Campionati e classifiche", "Presenze"]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  }
  await expect(page.getByText("Sedute in calendario", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Preparazione delle sedute", { exact: true })).toHaveCount(0);
});

test("Amministrazione e contabilità cannot open technical routes directly", async ({ page }) => {
  for (const route of ["/training", "/training/convocazioni", "/attendance", "/exercises", "/campionati", "/scuola-calcio/training", "/settore-giovanile/campionati", "/prima-squadra/calendari/1", "/programmazione-gare", "/tactical-board"]) {
    await page.goto(`${route}?role=admin`);
    await expect(page.getByRole("heading", { name: "Accesso non disponibile" })).toBeVisible();
  }
});
