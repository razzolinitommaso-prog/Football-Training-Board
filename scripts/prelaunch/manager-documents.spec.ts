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
  const times = editor.getByLabel("Inizio", { exact: true }).or(editor.getByLabel("Fine", { exact: true }));
  await expect(times).toHaveCount(2);
  await expect.poll(() => times.evaluateAll(([start, end]) =>
    Math.abs(start.getBoundingClientRect().top - end.getBoundingClientRect().top),
  )).toBeLessThanOrEqual(1);
  await editor.getByLabel("Data della gara").fill("2020-12-13");
  await editor.getByRole("combobox", { name: "Regione", exact: true }).selectOption("Toscana");
  await expect(editor.getByRole("combobox", { name: "Delegazione", exact: true }).locator("option")).toHaveCount(11);
  await editor.getByRole("combobox", { name: "Delegazione", exact: true }).selectOption("Firenze");
  await editor.getByRole("combobox", { name: "Regione", exact: true }).selectOption("Emilia-Romagna");
  await expect(editor.getByRole("combobox", { name: "Delegazione", exact: true })).toHaveValue("");
  await editor.getByRole("combobox", { name: "Regione", exact: true }).selectOption("Toscana");
  await editor.getByRole("combobox", { name: "Delegazione", exact: true }).selectOption("Firenze");
  await editor.getByRole("combobox", { name: "Società responsabile", exact: true }).selectOption("__add__");
  await editor.getByLabel("Nome della società").fill("FCD BORGO SAN LORENZO");
  await editor.getByRole("button", { name: "Salva referto" }).click();
  await expect(editor.getByRole("status")).toHaveText("Referto salvato.");
  await editor.getByRole("button", { name: "Firme", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 600 });
  await page.evaluate(() => {
    const url = URL.createObjectURL(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
    window.dispatchEvent(new CustomEvent("ftb-export-download", {
      detail: { artifact: { url, previewUrl: url, filename: "referto-prova.pdf", local: true } },
    }));
  });
  const downloadPanel = editor.getByRole("status", { name: "Download esportazione" });
  await expect(downloadPanel.getByRole("link", { name: "Scarica PDF" })).toBeInViewport({ ratio: 1 });
  await expect(downloadPanel.getByRole("link", { name: "Apri PDF" })).toBeInViewport({ ratio: 1 });
  await downloadPanel.getByRole("link", { name: "Scarica PDF" }).click({ trial: true });
  await downloadPanel.getByRole("link", { name: "Apri PDF" }).click({ trial: true });
  await downloadPanel.getByRole("button", { name: "Chiudi" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Firma referto", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Firma referto" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Nome e cognome")).toHaveValue("Dirigente Collaudo");
  await expect(dialog.getByLabel("Numero di tessera o matricola")).toHaveValue("00042");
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
