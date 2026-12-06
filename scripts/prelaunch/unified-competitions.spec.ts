import { test, expect } from "@playwright/test";

const sectors = [
  ["scuola-calcio", 11, "Primi Calci 1° anno"],
  ["settore-giovanile", 12, "Juniores"],
  ["prima-squadra", 13, "Prima Squadra"],
] as const;

for (const [section, teamId, name] of sectors) {
  test(`Unified competitions and federal import in ${section}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`/${section}/campionati?role=secretary&scenario=unified-competitions&teamId=${teamId}&view=classifiche`);
    const views = page.getByRole("navigation", { name: "Viste delle gare" });
    await expect(views.getByRole("link", { name: "Campionati e classifiche" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("link", { name: /^Apri scheda partita/ })).toHaveCount(0);
    await views.getByRole("link", { name: "Programmazione gare" }).click();
    await expect(views.getByRole("link", { name: "Programmazione gare" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("combobox", { name: "Annata di lavoro" })).toContainText(name);
    await page.getByRole("button", { name: "Importa PDF federale · " + name }).click();
    await expect(page).toHaveURL(new RegExp(`/${section}/calendari/${teamId}\\?phase=.*&importPdf=federal`));
  });
}
