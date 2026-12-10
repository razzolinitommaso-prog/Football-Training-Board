import { expect, test } from "@playwright/test";

test("Segreteria maps an original PDF once and assigns it to two annate", async ({ page }) => {
  await page.goto("/secretary/match-documents?role=secretary&scenario=secretary-match-documents");
  await page.getByRole("button", { name: "Carica modello per annata" }).click();
  const form = page.getByRole("region", { name: "Carica modello per annata" });
  await form.locator('input[type="file"]').setInputFiles("artifacts/football-training-board/src/lib/referto-primi-calci.pdf");
  await form.getByRole("textbox", { name: "Titolo del modello" }).fill("Modello condiviso di collaudo");
  await form.getByRole("combobox", { name: "Regione" }).selectOption("Toscana");
  await form.locator("input[list='referto-delegations']").fill("Firenze");
  await form.getByRole("checkbox", { name: /Primi Calci/ }).check();
  await form.getByRole("checkbox", { name: "Pulcini 2° anno" }).check();

  const canvas = form.locator("canvas");
  await expect(canvas).toHaveAttribute("width", "800");
  async function mark() {
    await canvas.scrollIntoViewIfNeeded();
    const bounds = (await canvas.boundingBox())!;
    const startX = bounds.x + bounds.width * .35;
    const startY = bounds.y + bounds.height * .45;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 80, startY + 25, { steps: 6 });
    await page.mouse.up();
  }
  await expect(async () => {
    await mark();
    await expect(form.getByText("Delegazione · pag. 1", { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 8000 });
  await form.getByRole("combobox", { name: "Campo", exact: true }).selectOption("dirigente_1");
  await expect(async () => {
    await mark();
    await expect(form.getByText("Firma dirigente società 1 · pag. 1", { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 8000 });
  await form.getByRole("button", { name: "Attiva modello" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText("Modello condiviso di collaudo", { exact: true })).toBeVisible();
  await expect(page.getByText(/Primi Calci.+Pulcini 2° anno/)).toBeVisible();
});
