import { decodeTrunks } from "./yolo.mjs";
import { createImageInput } from "./image-input.mjs";

const modelFolder = new URL("./inference/", import.meta.url);
let sharedSession;
let inFlight = Promise.resolve();
let inputTransform;
let inputDimensions;

async function initialize() {
  const [ort, config] = await Promise.all([
    import("./inference/ort/ort.wasm.min.mjs"),
    fetch(new URL("model.json", modelFolder)),
  ]);
  if (!config.ok) throw new Error("Файл настроек модели недоступен.");
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("ort/", modelFolder).href;
  const meta = await config.json();
  const session = await ort.InferenceSession.create(new URL("vine-trunk-yolov2.onnx", modelFolder).href, {
    executionProviders: ["wasm"],
  });
  return { ort, meta, session };
}

export function loadDetector() {
  sharedSession ??= initialize().catch((error) => {
    sharedSession = undefined;
    throw error;
  });
  return sharedSession;
}

export function runTensor({ ort, meta, session }, image) {
  const result = inFlight.then(async () => {
    const input = new ort.Tensor("float32", image, meta.inputShape);
    let output;
    try {
      const outputs = await session.run({ [meta.inputName]: input });
      output = outputs[meta.outputName];
      return { data: output.data.slice(), dims: output.dims };
    } finally {
      input.dispose();
      output?.dispose();
    }
  });
  inFlight = result.catch(() => {});
  return result;
}

export async function detectFrame(model, media, canvas, threshold = model.meta.threshold) {
  const [, , height, width] = model.meta.inputShape;
  const sourceWidth = media.videoWidth ?? media.naturalWidth;
  const sourceHeight = media.videoHeight ?? media.naturalHeight;
  const dimensions = `${sourceWidth}x${sourceHeight}:${width}x${height}`;
  if (dimensions !== inputDimensions) {
    inputTransform = createImageInput(sourceWidth, sourceHeight, width, height);
    inputDimensions = dimensions;
  }
  if (canvas.width !== sourceWidth || canvas.height !== sourceHeight) {
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
  }
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(media, 0, 0, sourceWidth, sourceHeight);
  const image = inputTransform(context.getImageData(0, 0, sourceWidth, sourceHeight).data);
  const { data, dims } = await runTensor(model, image);
  return decodeTrunks(data, dims, model.meta, sourceWidth, sourceHeight, threshold);
}
