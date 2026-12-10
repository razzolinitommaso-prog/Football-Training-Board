import { expect, test } from "@playwright/test";

test("Segreteria maps an original PDF once and assigns it to two annate", async ({ page }) => {
  await page.goto("/secretary/match-documents?role=secretary&scenario=secretary-match-documents");
  await page.getByRole("button", { name: "Carica modello per annata" }).click();
  const form = page.getByRole("region", { name: "Carica modello per annata" });
  const upload = form.locator('input[type="file"]');
  await upload.setInputFiles("artifacts/football-training-board/src/lib/referto-piccoli-amici.pdf");
  await expect(form.getByText("Delegazione · pag. 1", { exact: true })).toBeVisible();
  await expect(form.getByText("Firma dirigente società 1 · pag. 2", { exact: true })).toBeVisible();
  await upload.setInputFiles("artifacts/football-training-board/src/lib/referto-primi-calci.pdf");
  await form.getByRole("textbox", { name: "Titolo del modello" }).fill("Modello condiviso di collaudo");
  await form.getByRole("combobox", { name: "Regione" }).selectOption("Toscana");
  await form.locator("input[list='referto-delegations']").fill("Firenze");
  await form.getByRole("checkbox", { name: /Primi Calci/ }).check();
  await form.getByRole("checkbox", { name: "Pulcini 2° anno" }).check();

  await expect(form.getByText(/Modello già riconosciuto/)).toBeVisible();
  await expect(form.getByText("Delegazione · pag. 1", { exact: true })).toBeVisible();
  await expect(form.getByText("Firma dirigente società 1 · pag. 2", { exact: true })).toBeVisible();
  await expect(form.getByRole("button", { name: "Attiva modello" })).toBeDisabled();
  await form.getByRole("checkbox", { name: /Confermo i campi/ }).check();
  await form.getByRole("button", { name: "Attiva modello" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText("Modello condiviso di collaudo", { exact: true })).toBeVisible();
  await expect(page.getByText(/Primi Calci.+Pulcini 2° anno/)).toBeVisible();
});
