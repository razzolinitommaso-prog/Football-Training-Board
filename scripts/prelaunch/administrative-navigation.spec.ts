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
