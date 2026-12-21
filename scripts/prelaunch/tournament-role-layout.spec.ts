import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";

for (const role of ["secretary", "technical_director"]) {
  for (const width of [390, 1280]) {
    test(`Shared tournament calendar ${role} ${width}px`, async ({ page, request }, testInfo) => {
      if (role === "technical_director" && width === 390) test.setTimeout(90000);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/scuola-calcio/calendari/11?role=${role}&phase=tornei&sharedTournament=700&scenario=tournament-role-layout`);
      await expect(page.getByRole("region", { name: "Tornei condivisi tra annate" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Tutti i tornei", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: /Programmi tornei · supporto/ })).toHaveCount(0);
      if (role === "technical_director" && width === 390) {
        await page.getByRole("button", { name: "Compila programma manualmente" }).click();
        const editor = page.getByRole("dialog", { name: /Programma/ });
        await editor.getByLabel("Squadre invitate").fill("Vicchio\nRufina");
        await editor.getByRole("button", { name: "Configura lavagna campi" }).click();
        await expect(editor.getByRole("status")).toHaveText("9 campi nella disposizione calcolata");
        await editor.getByRole("button", { name: "Ruota di 90°" }).click();
        await expect(editor.getByRole("alert")).toContainText("Controlla margini e distanze");
        await editor.getByLabel("Campi da usare", { exact: false }).fill("1");
        await editor.getByLabel("Da sinistra (m)").fill("12");
        await editor.getByLabel("Da sinistra (m)").press("Tab");
        await expect(editor.getByLabel("Da sinistra (m)")).toHaveValue("12");
        const pitch = editor.getByRole("button", { name: "Seleziona Campo 1" });
        await pitch.scrollIntoViewIfNeeded();
        const bounds = (await pitch.boundingBox())!;
        await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await page.mouse.move(bounds.x + bounds.width / 2 + 20, bounds.y + bounds.height / 2, { steps: 3 });
        await page.mouse.up();
        await expect(editor.getByLabel("Da sinistra (m)")).not.toHaveValue("12");
        await editor.getByRole("button", { name: /Aggiungi gara o finale/ }).click();
        await editor.locator("summary").filter({ hasText: "Campo —" }).click();
        await editor.getByLabel("Squadra 1").selectOption("Rufina");
        await editor.getByLabel("Squadra 2").selectOption("Vicchio");
        await editor.getByLabel("Campo", { exact: true }).fill("Campo 1");
        await expect(editor.getByRole("button", { name: "Salva programma dell’annata" })).toBeEnabled();
        expect(await editor.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        await editor.getByRole("button", { name: "Salva programma dell’annata" }).click();
        await expect(editor).toBeHidden();
        await page.getByRole("button", { name: "Scarica programma PDF" }).click();
        const download = page.getByRole("status", { name: "Download esportazione" }).getByRole("link", { name: "Scarica PDF", exact: true });
        await expect(download).toHaveAttribute("href", /ticket=/);
        const response = await request.get((await download.getAttribute("href"))!);
        expect(response.ok()).toBe(true);
        const bytes = await response.body();
        await writeFile(testInfo.outputPath("programma-torneo.pdf"), bytes);
        const pdf = bytes.toString();
        expect(pdf.startsWith("%PDF-")).toBe(true);
        expect(pdf).toContain("Campo 1");
        expect(pdf).toContain("Vicchio");
        expect(pdf).toContain("Rufina");
        expect(pdf).toContain("Lavagna campi");
        expect(pdf).toContain("/ClubLogo Do");
        expect(pdf).toContain("Via del Campo 12");
        expect(pdf).toContain("Via Roma 21");
        expect(pdf).toContain("Entrare dal cancello nord.");
        expect(pdf).not.toContain("Accesso bar");
        expect(pdf.indexOf("Programma gare")).toBeLessThan(pdf.indexOf("Lavagna campi"));
        expect(pdf.indexOf("Lavagna campi")).toBeLessThan(pdf.indexOf("Regolamento e informazioni pratiche"));
        expect(pdf.match(/ re B/g)).toHaveLength(3); // Perimeter and two goals.
        await page.getByRole("button", { name: "Lavagna campi", exact: true }).click();
        await page.getByRole("button", { name: "Modifica lavagna e numero campi" }).click();
        await expect(editor.getByLabel("Campi da usare", { exact: false })).toBeFocused();
        await expect(editor.getByLabel("Squadre invitate")).toHaveValue(/Rufina/);
        await editor.getByLabel("Squadra da sostituire").selectOption("Rufina");
        await editor.getByLabel("Nuova società").fill("Nuova società test");
        await editor.getByRole("button", { name: "Sostituisci squadra", exact: true }).click();
        await expect(editor.locator("summary").filter({ hasText: "Nuova società test" })).toBeVisible();
        await expect(editor.getByLabel("Squadre invitate")).not.toHaveValue(/Rufina/);
        await editor.getByRole("checkbox", { name: "Nuova società test", exact: true }).check();
        await editor.getByRole("button", { name: /Anteprima rimozione e ricalcolo/ }).click();
        await expect(editor.getByRole("heading", { name: "Anteprima del nuovo programma" })).toBeVisible();
        await expect(editor.getByRole("button", { name: "Salva programma dell’annata" })).toBeDisabled();
        await editor.getByRole("button", { name: "Applica anteprima" }).click();
        await expect(editor.getByLabel("Squadre invitate")).not.toHaveValue(/Nuova società test/);
        await expect(editor.locator("summary").filter({ hasText: "Nuova società test" })).toHaveCount(0);
        await editor.getByRole("button", { name: "Nuova disposizione mista" }).click();
        await editor.getByLabel("Formato nuovo campo").selectOption("3");
        await editor.getByRole("button", { name: "Aggiungi campo" }).click();
        await expect(editor.getByRole("button", { name: "Seleziona Campo 2" })).toBeVisible();
        await expect(editor.getByLabel("Formato del campo")).toHaveValue("3");
        await editor.getByLabel("Formato nuovo campo").selectOption("7");
        await editor.getByRole("button", { name: "Aggiungi campo" }).click();
        await expect(editor.getByLabel("Formato del campo")).toHaveValue("7");
        await expect(editor.getByRole("button", { name: "Seleziona Campo 3" })).toBeVisible();
        await editor.getByRole("button", { name: "Annulla", exact: true }).click();
        await page.getByRole("button", { name: "Info e documenti", exact: true }).click();
        await page.getByRole("button", { name: "Modifica dati comuni" }).click();
        const common = page.getByRole("dialog", { name: "Modifica dati comuni" });
        await common.getByText("Accesso ristorante", { exact: true }).click();
        await expect(common.getByRole("textbox", { name: "Indirizzo (facoltativo)", exact: true }).filter({ visible: true })).toHaveValue("Via Roma 21");
        await common.press("Escape");
      }
      if (role === "secretary") {
        await page.getByRole("button", { name: "Lavagna campi", exact: true }).click();
        await expect(page.getByRole("button", { name: /Configura lavagna|Modifica lavagna/ })).toHaveCount(0);
      }
      await page.getByRole("button", { name: "Info e documenti", exact: true }).click();
      await page.getByRole("button", { name: "Elimina torneo", exact: true }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation).toContainText("Eliminare il torneo per tutte le annate?");
      await confirmation.getByRole("button", { name: "Annulla", exact: true }).click();
      await page.getByRole("link", { name: "Tutti i tornei", exact: true }).click();
      await page.getByRole("button", { name: "Crea torneo", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    });
  }
}
