import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import templateUrl from "./referto-piccoli-amici.pdf?url";
import { piccoliAmiciFields, type PiccoliAmiciFields } from "@workspace/api-zod";

export async function buildPiccoliAmiciPdf(fields: PiccoliAmiciFields) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = getDocument({ url: templateUrl });
  try {
    const pdf = await task.promise;
    const widgets = await pdf.getFieldObjects();
    if (pdf.numPages !== 2 || !widgets || piccoliAmiciFields.some(field => !widgets[field]?.length)) {
      throw new Error("Il modello PDF del referto risulta incompleto.");
    }
    for (const [field, value] of Object.entries(fields)) {
      for (const widget of widgets[field] ?? []) {
        if ("id" in widget && typeof widget.id === "string") pdf.annotationStorage.setValue(widget.id, { value });
      }
    }
    const bytes = await pdf.saveDocument();
    return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
  } finally {
    await task.destroy();
  }
}
