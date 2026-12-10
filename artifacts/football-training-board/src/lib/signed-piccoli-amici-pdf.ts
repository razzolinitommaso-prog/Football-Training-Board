import { PDFCheckBox, PDFDocument, PDFTextField, StandardFonts, rgb } from "pdf-lib/dist/pdf-lib.esm.js";
import { piccoliAmiciSignerRole, type PiccoliAmiciFields, type PiccoliAmiciSignature } from "@workspace/api-zod";
import templateUrl from "./referto-piccoli-amici.pdf?url";

const ink = rgb(0.06, 0.13, 0.24);
const dateTime = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short",
});

export async function buildSignedPiccoliAmiciPdf(
  matchId: number, version: number, fields: PiccoliAmiciFields, signatures: PiccoliAmiciSignature[],
) {
  const response = await fetch(templateUrl);
  if (!response.ok) throw new Error("Impossibile caricare il modello del referto.");
  const pdf = await PDFDocument.load(await response.arrayBuffer());
  const form = pdf.getForm();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  function printable(value: string) {
    return Array.from(value.normalize("NFC"), char => supported.has(char.codePointAt(0)!) ? char : "?").join("");
  }
  for (const [name, value] of Object.entries(fields)) {
    const field = form.getField(name);
    if (field instanceof PDFTextField && typeof value === "string") field.setText(printable(value));
    if (field instanceof PDFCheckBox) {
      if (value === true) field.check();
      else field.uncheck();
    }
  }

  const page = pdf.getPage(1);
  const signatureBoxes = signatures.map(signature => {
    if (signature.version !== version) throw new Error("La firma appartiene a un’altra versione del referto.");
    const field = form.getTextField(`dirigente_${signature.slot}`);
    const box = field.acroField.getWidgets()[0].getRectangle();
    field.setText("");
    return { signature, box };
  });
  form.updateFieldAppearances(font);
  form.flatten({ updateFieldAppearances: false });
  for (const { signature, box: { x, y, width, height } } of signatureBoxes) {
    const points = signature.strokes.flat();
    const [left, top, right, bottom] = [
      Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1])),
      Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1])),
    ];
    // The signing pad uses a fixed 5:2 aspect ratio.
    const scale = Math.min((width - 8) / Math.max(2.5 * (right - left), 0.001), (height - 2) / Math.max(bottom - top, 0.001));
    for (const stroke of signature.strokes) {
      for (let i = 1; i < stroke.length; i++) {
        const toPage = ([px, py]: [number, number]) => ({
          x: x + 3 + (px - left) * scale * 2.5,
          y: y + height - 1 - (py - top) * scale,
        });
        page.drawLine({ start: toPage(stroke[i - 1]), end: toPage(stroke[i]), thickness: 1, color: ink });
      }
    }
    const name = printable(signature.name);
    page.drawText(name, { x, y: y - 10, size: Math.min(8, width * 8 / font.widthOfTextAtSize(name, 8)), font, color: ink });
  }

  const register = pdf.addPage([page.getWidth(), page.getHeight()]);
  register.drawText("Registro delle firme e approvazioni", { x: 38, y: 792, size: 19, font, color: ink });
  register.drawText(`Referto Piccoli Amici - Gara ${matchId} - Versione ${version}`, { x: 38, y: 769, size: 11, font, color: ink });
  function line(text: string, y: number, size: number) {
    const value = printable(text);
    const parts = value.split(/\s+/);
    let row = "";
    for (const word of parts) {
      const proposed = row ? row + " " + word : word;
      if (row && font.widthOfTextAtSize(proposed, size) > 510) {
        register.drawText(row, { x: 38, y, size, font, color: ink });
        y -= 13;
        row = word;
      } else row = proposed;
    }
    if (row) register.drawText(row, { x: 38, y, size, font, color: ink });
    return y - 15;
  }
  let y = 732;
  for (const { slot, name, registration, club, signedAt } of [...signatures].sort((a, b) => a.slot - b.slot)) {
    const position = slot === 7 ? "Dirigente arbitro" : `Società ${slot} - ${piccoliAmiciSignerRole(slot)}`;
    y = line(`${position}: ${name}`, y, 12);
    y = line(`Tessera/matricola ${registration}${club ? " - Società rappresentata: " + club : ""}`, y, 10);
    y = line(`Firma e approvazione registrate il ${dateTime.format(new Date(signedAt))} (ora italiana)`, y, 10) - 13;
  }
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}
