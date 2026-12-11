import { PDFCheckBox, PDFDocument, PDFTextField, StandardFonts, rgb } from "pdf-lib/dist/pdf-lib.esm.js";
import { matchRefertoInputKind, type RefertoTemplate, type RefertoTemplateMark, matchRefertoLabels, piccoliAmiciSignerRole, type MatchRefertoModel, type PiccoliAmiciFields, type PiccoliAmiciSignature } from "@workspace/api-zod";
import { schoolRefertoLayout, schoolRefertoTemplate } from "./school-referto-layout";
import templateUrl from "./referto-piccoli-amici.pdf?url";

const ink = rgb(0.06, 0.13, 0.24);
const dateTime = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short",
});

export async function buildSchoolRefertoPdf(
  model: MatchRefertoModel, matchId: number, version: number, fields: PiccoliAmiciFields, signatures: PiccoliAmiciSignature[],
  custom?: { template: RefertoTemplate; bytes: ArrayBuffer },
) {
  let bytes = custom?.bytes;
  if (!bytes) {
    const response = await fetch(model === "piccoli-amici" ? templateUrl : schoolRefertoTemplate(model));
    if (!response.ok) throw new Error("Impossibile caricare il modello del referto.");
    bytes = await response.arrayBuffer();
  }
  const pdf = await PDFDocument.load(bytes);
  if (pdf.getPageCount() !== (custom?.template.pageCount ?? 2)) throw new Error("Il modello del referto risulta incompleto.");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  function printable(value: string) {
    return Array.from(value.normalize("NFC"), char => supported.has(char.codePointAt(0)!) ? char : "?").join("");
  }
  const page = pdf.getPage(custom ? 0 : 1);
  const sx = page.getWidth() / 704;
  const sy = page.getHeight() / 995;
  const placed = custom || model === "piccoli-amici" ? null : schoolRefertoLayout(model);
  const form = placed || custom ? null : pdf.getForm();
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

  function customBox(mark: RefertoTemplateMark) {
    const target = pdf.getPage(mark.page);
    const width = target.getWidth();
    const height = target.getHeight();
    return { target, box: { x: mark.x * width, y: (1 - mark.y - mark.height) * height,
      width: mark.width * width, height: mark.height * height } };
  }
  for (const mark of custom?.template.marks ?? []) {
    const value = fields[mark.field];
    if (!value || mark.field.startsWith("dirigente_")) continue;
    const kind = matchRefertoInputKind(mark.field);
    if (kind === "rating" && value !== mark.choice) continue;
    const label = kind === "text" ? printable(String(value)).replace(/\s+/g, " ") : "X";
    const { target, box: { x, y, width, height } } = customBox(mark);
    const size = Math.min(11, height * .78, width * 10 / Math.max(1, font.widthOfTextAtSize(label, 10)));
    target.drawText(label, { x, y: y + height * .12, size, font, color: ink });
  }

  const signatureBoxes = signatures.map(signature => {
    if (signature.version !== version) throw new Error("La firma appartiene a un’altra versione del referto.");
    if (custom) {
      const mark = custom.template.marks.find(mark => mark.field === `dirigente_${signature.slot}`);
      if (!mark) throw new Error("Riquadro di firma non disponibile.");
      return { signature, ...customBox(mark) };
    }
    if (placed) {
      const line = placed.signatures[signature.slot];
      if (!line) throw new Error("Il riquadro di firma non appartiene a questo modello.");
      const [x, y, end] = line;
      return { signature, target: page, box: { x: x * sx, y: page.getHeight() - y * sy, width: (end - x) * sx, height: 19 } };
    }
    const field = form!.getTextField(`dirigente_${signature.slot}`);
    const box = field.acroField.getWidgets()[0].getRectangle();
    field.setText("");
    return { signature, target: page, box };
  });
  form?.updateFieldAppearances(font);
  form?.flatten({ updateFieldAppearances: false });
  for (const { signature, target, box: { x, y, width, height } } of signatureBoxes) {
    const points = signature.strokes.flat();
    const [left, top, right, bottom] = [
      Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1])),
      Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1])),
    ];
    // Fit the ink bounds instead of the signing pad's fixed aspect ratio.
    const insetX = Math.min(1.5, width * .05);
    const insetY = Math.min(1.5, height * .05);
    const inkWidth = width - 2 * insetX;
    const inkHeight = height - 2 * insetY;
    const toPage = ([px, py]: [number, number]) => ({
      x: x + insetX + inkWidth * (right > left ? (px - left) / (right - left) : .5),
      y: y + insetY + inkHeight * (bottom > top ? (bottom - py) / (bottom - top) : .5),
    });
    const thickness = Math.min(1.15, insetX, insetY);
    for (const stroke of signature.strokes) {
      for (let i = 1; i < stroke.length; i++) {
        target.drawLine({ start: toPage(stroke[i - 1]), end: toPage(stroke[i]), thickness, color: ink });
      }
    }
    const name = printable(signature.name);
    if (!custom) target.drawText(name, { x, y: y - (signature.slot >= 8 ? 20 : 10), size: Math.min(8, width * 8 / font.widthOfTextAtSize(name, 8)), font, color: ink });
  }

  if (!signatures.length) return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });

  const register = pdf.addPage(custom ? [595.28, 841.89] : [page.getWidth(), page.getHeight()]);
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
