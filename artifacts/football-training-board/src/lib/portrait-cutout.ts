import type { SelfieSegmentation as Segmenter } from "@mediapipe/selfie_segmentation";
import runtime from "@mediapipe/selfie_segmentation/selfie_segmentation.js?url";
import graph from "@mediapipe/selfie_segmentation/selfie_segmentation.binarypb?url";
import model from "@mediapipe/selfie_segmentation/selfie_segmentation.tflite?url";
import landscape from "@mediapipe/selfie_segmentation/selfie_segmentation_landscape.tflite?url";
import simdLoader from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.js?url";
import simdWasm from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.wasm?url";
import simdData from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.data?url";
import wasmLoader from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.js?url";
import wasm from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.wasm?url";

const assets: Record<string, string> = {
  "selfie_segmentation.binarypb": graph,
  "selfie_segmentation.tflite": model,
  "selfie_segmentation_landscape.tflite": landscape,
  "selfie_segmentation_solution_simd_wasm_bin.js": simdLoader,
  "selfie_segmentation_solution_simd_wasm_bin.wasm": simdWasm,
  "selfie_segmentation_solution_simd_wasm_bin.data": simdData,
  "selfie_segmentation_solution_wasm_bin.js": wasmLoader,
  "selfie_segmentation_solution_wasm_bin.wasm": wasm,
};

type RuntimeWindow = Window & { SelfieSegmentation?: typeof Segmenter };
let runtimeReady: Promise<typeof Segmenter> | undefined;

function loadRuntime() {
  const host = window as RuntimeWindow;
  runtimeReady ??= new Promise<typeof Segmenter>((resolve, reject) => {
    if (host.SelfieSegmentation) return resolve(host.SelfieSegmentation);
    const script = document.createElement("script");
    script.src = runtime;
    script.onload = () => {
      if (host.SelfieSegmentation) resolve(host.SelfieSegmentation);
      else reject(new Error("Modello di scontorno non disponibile."));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error("Modello di scontorno non disponibile."));
    };
    document.head.append(script);
  }).catch(error => {
    runtimeReady = undefined;
    throw error;
  });
  return runtimeReady;
}

export async function makePortraitCutout(source: string, previous?: string): Promise<string> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const Segment = await loadRuntime();
  const segmenter = new Segment({ locateFile: filename => {
    const asset = assets[filename];
    if (!asset) throw new Error("Risorsa di scontorno non disponibile.");
    return new URL(asset, document.baseURI).href;
  }});
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Anteprima non disponibile.");
    let output: string | undefined;
    const input = document.createElement("canvas");
    input.width = canvas.width;
    input.height = canvas.height;
    const inputContext = input.getContext("2d");
    if (!inputContext) throw new Error("Anteprima non disponibile.");
    if (previous) {
      inputContext.translate(input.width, 0);
      inputContext.scale(-1, 1);
    }
    inputContext.drawImage(image, 0, 0, input.width, input.height);
    const first = previous ? new Image() : null;
    if (first && previous) {
      first.src = previous;
      await first.decode();
    }
    segmenter.setOptions({ modelSelection: previous ? 1 : 0 });
    segmenter.onResults(({ segmentationMask }) => {
      context.save();
      if (first) {
        context.translate(canvas.width, 0);
        context.scale(-1, 1);
      }
      context.drawImage(segmentationMask, 0, 0, canvas.width, canvas.height);
      context.restore();
      const mask = context.getImageData(0, 0, canvas.width, canvas.height);
      if (first) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(first, 0, 0, canvas.width, canvas.height);
        const firstMask = context.getImageData(0, 0, canvas.width, canvas.height);
        for (let index = 3; index < mask.data.length; index += 4) {
          const original = firstMask.data[index];
          const second = mask.data[index];
          // Keep the solid subject and the clear background. At the edge,
          // use the second opinion only where it has high confidence.
          const uncertainty = Math.min(1, original / 48, (255 - original) / 48);
          const confidence = Math.max(0, (Math.abs(second - 127.5) - 48) / 79.5);
          mask.data[index] = Math.round(original + (second - original) * uncertainty * confidence * .65);
        }
        context.putImageData(mask, 0, 0);
      }
      let foreground = 0;
      for (let index = 3; index < mask.data.length; index += 4) {
        if (mask.data[index] > 160) foreground++;
      }
      context.globalCompositeOperation = "source-in";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (foreground < canvas.width * canvas.height * .015) return;
      output = canvas.toDataURL("image/png");
    });
    await segmenter.send({ image: input });
    if (!output) throw new Error("La sagoma non è abbastanza chiara. Prova con un ritratto più ravvicinato.");
    return output;
  } finally {
    await segmenter.close();
  }
}
