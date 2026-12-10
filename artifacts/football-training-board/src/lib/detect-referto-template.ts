import { matchRefertoInputKind, refertoTemplateFields, type RefertoTemplateMark } from "@workspace/api-zod";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { schoolRefertoLayout } from "./school-referto-layout";

type Mark = RefertoTemplateMark;
type Label = { text: string; x: number; y: number; width: number; height: number };
const layouts = {
  "80c3cbf9306e4c07feb20a412186e094c0daf064a2924b133b17f7f24962a8ff": "primi-calci",
  "e709c6026151114bf8641cb61eb441c93741fb3bf329754729e809d4d75721a5": "pulcini",
  "cdde256754c2d512501b35e7a59a5dd035574eddc2b4e37f6f7af8130e2d3c13": "esordienti",
} as const;

const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const fields = new Map(refertoTemplateFields.map(field => [normalize(field), field]));

function identify(text: string, allowCanonical: boolean) {
  const name = normalize(text);
  const own = /^dirigente ([1-9])$/.exec(name);
  if (allowCanonical && own) return `dirigente_${own[1]}`;
  if (/^(?:firma )?dirigente arbitro$/.test(name)) {
    if (allowCanonical && !/^firma /.test(name)) return "Dirigente responsabile";
    return "dirigente_7";
  }
  const coach = /^(?:firma )?tecnico (?:squadra|societa) ([12])$/.exec(name);
  if (coach) return `dirigente_${Number(coach[1]) + 7}`;
  const signer = /^(?:firma )?dirigente (?:squadra|societa) ([1-6])$/.exec(name);
  if (signer) return `dirigente_${signer[1]}`;
  const aliases: Record<string, string> = {
    "delegazione di": "Delegazione", "dir responsabile": "Dirigente responsabile",
    "dirigente responsabile": "Dirigente responsabile", "tec dir arbitro": "Dirigente responsabile",
    "n tess": "Numero tessera", "n tessera": "Numero tessera", "n di tessera": "Numero tessera",
    "squadra 1": "Società 1", "squadra 2": "Società 2", "club 1": "Società 1", "club 2": "Società 2",
    "campo di gioco": "Luogo", "ora di inizio": "Ora inizio", "ora di fine": "Ora fine",
  };
  if (aliases[name]) return aliases[name];
  if (allowCanonical) return fields.get(name);
  return /^(luogo|delegazione|ora inizio|ora fine|girone|societa [1-6]|giorno|mese|anno)$/.test(name)
    ? fields.get(name) : undefined;
}

function knownLayout(model: (typeof layouts)[keyof typeof layouts]): Mark[] {
  const layout = schoolRefertoLayout(model);
  const box = (field: string, page: number, x: number, y: number, w: number, h: number, choice?: Mark["choice"]) =>
    ({ field, page, x: x / 704, y: y / 995, width: w / 704, height: h / 995, choice });
  return [
    ...layout.marks.flatMap(mark => "line" in mark
      ? [box(mark.name, mark.page, mark.line[0], mark.line[1] - 13, mark.line[2] - mark.line[0], 13)]
      : mark.choices.map(([x, y], i) => box(mark.name, mark.page, x - 4, y - 5, 8, 10,
        mark.choices.length === 4 ? String(i + 1) as Mark["choice"] : undefined))),
    ...Object.entries(layout.signatures).map(([slot, [x, y, end]]) => box(`dirigente_${slot}`, 1, x, y - 22, end - x, 22)),
  ];
}

async function nativeLabels(page: PDFPageProxy): Promise<Label[]> {
  const content = await page.getTextContent();
  const viewport = page.getViewport({ scale: 1 });
  return content.items.flatMap(item => {
    if (!("str" in item) || !item.str.trim()) return [];
    const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const height = Math.abs(item.height) || 8;
    const label = item.str.replace(/\s*_{2,}.*$/, "").trim();
    if (!label) return [];
    return [{ text: label, x: x / viewport.width, y: (baseline - height) / viewport.height,
      width: item.width * (label.length / item.str.length) / viewport.width, height: height / viewport.height }];
  });
}

async function scanLabels(page: PDFPageProxy): Promise<Label[]> {
  const viewport = page.getViewport({ scale: 1400 / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("ita");
  try {
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    return (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => {
      const text = line.text.trim().replace(/\s*_{2,}.*$/, "");
      if (line.confidence < 65 || !identify(text, false)) return [];
      const { x0, x1, y0, y1 } = line.bbox;
      return [{ text, x: x0 / viewport.width, y: y0 / viewport.height,
        width: (x1 - x0) * text.length / Math.max(1, line.text.trim().length) / viewport.width,
        height: (y1 - y0) / viewport.height }];
    })));
  } finally { await worker.terminate(); }
}

function labelMarks(labels: Label[], page: number): Mark[] {
  return labels.flatMap(label => {
    const field = identify(label.text, false);
    if (!field) return [];
    const signature = field.startsWith("dirigente_");
    const x = signature ? Math.max(.025, label.x - .028) : label.x + label.width + .008;
    const y = signature ? label.y + label.height + .003 : label.y;
    const next = labels.filter(other => other.x > x && Math.abs(other.y - label.y) < .009 &&
      !/^[_\s-]+$/.test(other.text)).sort((a, b) => a.x - b.x)[0];
    const width = Math.min(signature ? .22 : .36, (signature ? .97 : next?.x ?? .97) - x - .006);
    const height = signature ? .022 : .015;
    return width > .021 && y >= 0 && y + height <= 1 ? [{ field, page, x, y, width, height }] : [];
  });
}

export async function detectRefertoTemplate(pdf: PDFDocumentProxy, file: File, active: () => boolean) {
  const digest = globalThis.crypto?.subtle ? Array.from(new Uint8Array(
    await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
  ), byte => byte.toString(16).padStart(2, "0")).join("") : "";
  const known = layouts[digest as keyof typeof layouts];
  if (known) return { marks: knownLayout(known), exact: true, scanFailed: false };

  const found: Mark[] = [];
  let scanFailed = false;
  for (let i = 0; i < pdf.numPages && active(); i++) {
    const page = await pdf.getPage(i + 1);
    if (page.rotate || page.view[0] || page.view[1]) continue;
    const viewport = page.getViewport({ scale: 1 });
    const annotations = await page.getAnnotations();
    const mapped = annotations.flatMap(annotation => {
      if (annotation.subtype !== "Widget" || !annotation.rect || typeof annotation.fieldName !== "string") return [];
      const name = annotation.fieldName;
      const alternate = typeof annotation.alternativeText === "string" ? annotation.alternativeText : "";
      const field = annotation.fieldType === "Sig" && [name, alternate].some(label => normalize(label) === "dirigente arbitro")
        ? "dirigente_7" : identify(name, true) ?? identify(alternate, true);
      if (!field || matchRefertoInputKind(field) === "rating") return [];
      if (annotation.fieldType === "Sig" && !field.startsWith("dirigente_")) return [];
      const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(annotation.rect);
      const x = Math.min(x1, x2) / viewport.width;
      const y = Math.min(y1, y2) / viewport.height;
      const width = Math.abs(x2 - x1) / viewport.width;
      const height = Math.abs(y2 - y1) / viewport.height;
      return x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1
        ? [{ field, page: i, x, y, width, height }] : [];
    });
    let labels = await nativeLabels(page);
    if (!mapped.length && labels.length < 5 && active()) {
      try { labels = await scanLabels(page); } catch { scanFailed = true; }
    }
    const suggestions = labelMarks(labels, i);
    found.push(...mapped, ...suggestions.filter(mark =>
      !mapped.some(existing => existing.field === mark.field ||
        (existing.field.startsWith("dirigente_") && mark.field.startsWith("dirigente_") &&
          Math.abs(existing.x - mark.x) < .1 && Math.abs(existing.y - mark.y) < .04))));
  }
  const unique = [...new Map([...found].reverse().map(mark => [mark.field, mark])).values()];
  return { marks: unique, exact: false, scanFailed };
}
