import { getDocument, GlobalWorkerOptions, OPS, Util } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorker;

export async function readKitProductPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 360 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally { bitmap.close(); }
}

export async function readZeusPhotos(file: File) {
  const pdf = await getDocument({ data: await file.arrayBuffer() }).promise;
  const products: { name: string; photo: string }[] = [];
  try {
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const viewport = page.getViewport({ scale: 1.5 });
      const [operators, text] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
      const lines = text.items.flatMap(item => "str" in item && item.str.trim()
        ? [{ label: item.str.trim(), x: item.transform[4] + item.width / 2, y: item.transform[5] }] : []);
      const images: { x: number; y: number; width: number; height: number }[] = [];
      const stack: number[][] = [];
      let matrix = [1, 0, 0, 1, 0, 0];
      operators.fnArray.forEach((op, i) => {
        if (op === OPS.save) stack.push(matrix);
        if (op === OPS.restore) matrix = stack.pop() ?? matrix;
        if (op === OPS.transform) matrix = Util.transform(matrix, operators.argsArray[i]);
        if (op === OPS.paintImageXObject && matrix[0] > 24 && matrix[3] > 40 && !matrix[1] && !matrix[2]) {
          images.push({ x: matrix[4], y: matrix[5], width: matrix[0], height: matrix[3] });
        }
      });
      if (!images.length) continue;
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
      for (const image of images) {
        const name = lines.filter(line => {
          const gap = image.y - line.y;
          const nearest = images.filter(candidate => candidate.y - line.y > 4 && candidate.y - line.y < 42)
            .sort((a, b) => Math.abs(a.x + a.width / 2 - line.x) - Math.abs(b.x + b.width / 2 - line.x))[0];
          return nearest === image && gap < 42 && Math.abs(image.x + image.width / 2 - line.x) < 70 && !line.label.includes("€");
        }).sort((a, b) => b.y - a.y).map(line => line.label).join(" ");
        if (!name) continue;
        const [left, bottom, right, top] = viewport.convertToViewportRectangle(
          [image.x, image.y, image.x + image.width, image.y + image.height],
        );
        const crop = document.createElement("canvas");
        crop.width = Math.ceil(right - left);
        crop.height = Math.ceil(bottom - top);
        crop.getContext("2d")!.drawImage(canvas, left, top, right - left, bottom - top, 0, 0, crop.width, crop.height);
        products.push({ name, photo: crop.toDataURL("image/jpeg", 0.85) });
      }
    }
    return products;
  } finally { await pdf.destroy(); }
}
