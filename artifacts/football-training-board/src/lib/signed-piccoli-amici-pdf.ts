import { PDFCheckBox, PDFDocument, PDFTextField, StandardFonts, rgb } from "pdf-lib/dist/pdf-lib.esm.js";
import { matchRefertoLabels, piccoliAmiciSignerRole, type MatchRefertoModel, type PiccoliAmiciFields, type PiccoliAmiciSignature } from "@workspace/api-zod";
import { schoolRefertoLayout, schoolRefertoTemplate } from "./school-referto-layout";
import templateUrl from "./referto-piccoli-amici.pdf?url";

const ink = rgb(0.06, 0.13, 0.24);
const dateTime = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short",
});

export async function buildSchoolRefertoPdf(
  model: MatchRefertoModel, matchId: number, version: number, fields: PiccoliAmiciFields, signatures: PiccoliAmiciSignature[],
) {
  const response = await fetch(model === "piccoli-amici" ? templateUrl : schoolRefertoTemplate(model));
  if (!response.ok) throw new Error("Impossibile caricare il modello del referto.");
  const pdf = await PDFDocument.load(await response.arrayBuffer());
  if (pdf.getPageCount() !== 2) throw new Error("Il modello del referto risulta incompleto.");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  function printable(value: string) {
    return Array.from(value.normalize("NFC"), char => supported.has(char.codePointAt(0)!) ? char : "?").join("");
  }
  const page = pdf.getPage(1);
  const sx = page.getWidth() / 704;
  const sy = page.getHeight() / 995;
  const placed = model === "piccoli-amici" ? null : schoolRefertoLayout(model);
  const form = placed ? null : pdf.getForm();
  if (form) for (const [name, value] of Object.entries(fields)) {
    const field = form.getFieldMaybe(name);
    if (field instanceof PDFTextField && typeof value === "string") field.setText(printable(value));
    if (field instanceof PDFCheckBox) {
      if (value === true) field.check();
      else field.uncheck();
    }
  }

  if (placed) for (const mark of placed.marks) {
    const value = fields[mark.name];
    if (!value) continue;
    const target = pdf.getPage(mark.page);
    const xScale = target.getWidth() / 704;
    const yScale = target.getHeight() / 995;
    if ("line" in mark && typeof value === "string") {
      const [x, y, end] = mark.line;
      const label = printable(value);
      const size = Math.min(9, (end - x - 2) * xScale * 9 / Math.max(1, font.widthOfTextAtSize(label, 9)));
      target.drawText(label, { x: (x + 1) * xScale, y: target.getHeight() - (y - 2) * yScale, size, font, color: ink });
    } else if ("choices" in mark) {
      const point = mark.choices[value === true ? 0 : Number(value) - 1];
      if (!point) continue;
      const x = point[0] * xScale;
      const y = target.getHeight() - point[1] * yScale;
      target.drawLine({ start: { x: x - 3, y }, end: { x: x - 0.6, y: y - 2.4 }, thickness: 1.15, color: ink });
      target.drawLine({ start: { x: x - 0.6, y: y - 2.4 }, end: { x: x + 3.2, y: y + 3 }, thickness: 1.15, color: ink });
    }
  }

  const signatureBoxes = signatures.map(signature => {
    if (signature.version !== version) throw new Error("La firma appartiene a un’altra versione del referto.");
    if (placed) {
      const line = placed.signatures[signature.slot];
      if (!line) throw new Error("Il riquadro di firma non appartiene a questo modello.");
      const [x, y, end] = line;
      return { signature, box: { x: x * sx, y: page.getHeight() - y * sy, width: (end - x) * sx, height: 19 } };
    }
    const field = form!.getTextField(`dirigente_${signature.slot}`);
    const box = field.acroField.getWidgets()[0].getRectangle();
    field.setText("");
    return { signature, box };
  });
  form?.updateFieldAppearances(font);
  form?.flatten({ updateFieldAppearances: false });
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
    page.drawText(name, { x, y: y - (signature.slot >= 8 ? 20 : 10), size: Math.min(8, width * 8 / font.widthOfTextAtSize(name, 8)), font, color: ink });
  }

  if (!signatures.length) return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });

  const register = pdf.addPage([page.getWidth(), page.getHeight()]);
  register.drawText("Registro delle firme e approvazioni", { x: 38, y: 792, size: 19, font, color: ink });
  register.drawText(`Referto ${matchRefertoLabels[model]} - Gara ${matchId} - Versione ${version}`, { x: 38, y: 769, size: 11, font, color: ink });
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
    const position = slot === 7 ? "Dirigente arbitro" : `Società ${slot >= 8 ? slot - 7 : slot} - ${piccoliAmiciSignerRole(slot)}`;
    y = line(`${position}: ${name}`, y, 12);
    y = line(`Tessera/matricola ${registration}${club ? " - Società rappresentata: " + club : ""}`, y, 10);
    y = line(`Firma e approvazione registrate il ${dateTime.format(new Date(signedAt))} (ora italiana)`, y, 10) - 13;
  }
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}
