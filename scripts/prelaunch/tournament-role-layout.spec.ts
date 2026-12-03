import { test, expect } from "@playwright/test";

for (const role of ["secretary", "technical_director"]) {
  for (const width of [390, 1280]) {
    test(`Shared tournament calendar ${role} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/scuola-calcio/calendari/11?role=${role}&phase=tornei&sharedTournament=700&scenario=tournament-role-layout`);
      await expect(page.getByRole("region", { name: "Tornei condivisi tra annate" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Crea torneo", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: /Programmi tornei · supporto/ })).toHaveCount(0);
      await page.getByRole("button", { name: "Elimina torneo", exact: true }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation).toContainText("Eliminare il torneo per tutte le annate?");
      await confirmation.getByRole("button", { name: "Annulla", exact: true }).click();
      await page.getByRole("button", { name: "Crea torneo", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    });
  }
}
