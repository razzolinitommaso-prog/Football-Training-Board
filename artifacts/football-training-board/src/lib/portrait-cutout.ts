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

export async function makePortraitCutout(source: string): Promise<string> {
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
    segmenter.setOptions({ modelSelection: 0 });
    segmenter.onResults(({ segmentationMask }) => {
      context.drawImage(segmentationMask, 0, 0, canvas.width, canvas.height);
      const mask = context.getImageData(0, 0, canvas.width, canvas.height);
      let foreground = 0;
      for (let index = 3; index < mask.data.length; index += 4) {
        if (mask.data[index] > 160) foreground++;
      }
      if (foreground < canvas.width * canvas.height * .015) return;
      context.globalCompositeOperation = "source-in";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      output = canvas.toDataURL("image/png");
    });
    await segmenter.send({ image });
    if (!output) throw new Error("La sagoma non è abbastanza chiara. Prova con un ritratto più ravvicinato.");
    return output;
  } finally {
    await segmenter.close();
  }
}
