import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("Dirigente finds both match document libraries and a wide signature pad", async ({ page }) => {
  await page.goto("/dirigenti?role=team_manager&scenario=manager-documents");
  await expect(page.getByRole("link", { name: /Distinte gara/ })).toBeVisible();
  await page.getByRole("link", { name: /Referti gara/ }).click();
  await expect(page).toHaveURL(/\/dirigenti\/referti\?teamId=11$/);
  await page.getByRole("button", { name: "Apri referto" }).click();
  const editor = page.getByRole("dialog", { name: /Referto gara/ });
  await expect(editor.getByLabel("Data della gara")).toHaveValue("2020-12-10");
  const [start, end] = await Promise.all([editor.getByLabel("Inizio", { exact: true }).boundingBox(), editor.getByLabel("Fine", { exact: true }).boundingBox()]);
  expect(start!.y).toBeCloseTo(end!.y);
  await editor.getByLabel("Data della gara").fill("2020-12-13");
  await editor.getByRole("button", { name: "Salva referto" }).click();
  await expect(editor.getByRole("status")).toHaveText("Referto salvato.");
  await editor.getByRole("button", { name: "Firme", exact: true }).click();
  await page.getByRole("button", { name: "Firma referto", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Firma referto" });
  await expect(dialog).toBeVisible();
  const pad = dialog.getByRole("img", { name: "Riquadro firma" });
  await expect(pad).toBeVisible();
  expect((await pad.boundingBox())!.width).toBeGreaterThan(350);
  await dialog.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(dialog).toBeHidden();
  await editor.getByRole("button", { name: "Chiudi", exact: true }).click();
  await page.getByRole("link", { name: "Torna al cruscotto" }).click();
  await page.getByRole("link", { name: /Distinte gara/ }).click();
  await expect(page).toHaveURL(/\/dirigenti\/distinte\?teamId=11$/);
  await expect(page.getByText("Ospite di collaudo", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Scarica distinta PDF" })).toBeVisible();
});
