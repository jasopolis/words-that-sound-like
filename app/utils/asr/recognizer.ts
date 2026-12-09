// Browser glue for onnxruntime-web + the IPA model graphs. Everything is
// loaded lazily on first use so none of this (runtime, wasm binaries, model
// weights) touches the initial page bundle.
//
// The model files are NOT committed: they are the ONNX export of the
// Moonshine Streaming Tiny → English IPA fine-tune (encoder + merged decoder
// + character-level tokenizer). Fetch them into public/models/ with
// scripts/fetch-asr-model.mjs, or point NEXT_PUBLIC_ASR_MODEL_BASE at a
// hosted copy (e.g. a Hugging Face resolve URL).

import {
  createRecognizer,
  type OrtModuleLike,
  type Recognizer,
} from "./engine";

// Keep in sync with package.json ("onnxruntime-web") and the wasm CDN path
// below — the JS bundle and the .wasm binaries must come from the same
// version or the runtime refuses to load them.
const ORT_VERSION = "1.22.0";
const ORT_CDN = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;

// Moonshine Streaming Tiny attention geometry used to shape the prefill's
// empty KV-cache tensors (6 layers × 8 heads × 40-dim).
export const MODEL_HEADS = 8;
export const MODEL_HEAD_DIM = 40;

export function getModelBaseUrl(): string {
  const base = process.env.NEXT_PUBLIC_ASR_MODEL_BASE || "/models/";
  return base.endsWith("/") ? base : `${base}/`;
}

export function modelPaths(base = getModelBaseUrl()) {
  return {
    encoderPath: `${base}encoder_model_quantized.onnx`,
    decoderPath: `${base}decoder_model_merged_quantized.onnx`,
    vocabUrl: `${base}tokenizer.json`,
  };
}

let ortPromise: Promise<OrtModuleLike> | null = null;

export function loadOrt(): Promise<OrtModuleLike> {
  if (!ortPromise) {
    ortPromise = (async () => {
      const mod = await import("onnxruntime-web");
      const ort = ((mod as Record<string, unknown>).default ?? mod) as unknown as OrtModuleLike;
      // Serve the wasm binaries from the CDN build that matches the npm
      // version; bundlers otherwise resolve them to broken local paths.
      ort.env.wasm.wasmPaths = ORT_CDN;
      ort.env.wasm.numThreads = Math.min(
        4,
        navigator.hardwareConcurrency || 4,
      );
      return ort;
    })();
  }
  return ortPromise;
}

async function checkModelAvailable(paths: ReturnType<typeof modelPaths>) {
  // InferenceSession.create surfaces 404s as an opaque "fetch failed"; probe
  // first so users get told exactly what is missing and where to get it.
  const res = await fetch(paths.encoderPath, { method: "HEAD" });
  if (!res.ok) {
    throw new Error(
      `Speech model not found at ${paths.encoderPath}. Run \`node scripts/fetch-asr-model.mjs\` to download the graphs into public/models/, or point NEXT_PUBLIC_ASR_MODEL_BASE at a hosted copy (see README).`,
    );
  }
}

/**
 * Fail fast when the model graphs are missing, before the user records a
 * snippet they cannot transcribe.
 */
export function checkModelFiles(): Promise<void> {
  return checkModelAvailable(modelPaths());
}

let recognizerPromise: Promise<Recognizer> | null = null;

export function getRecognizer(): Promise<Recognizer> {
  if (!recognizerPromise) {
    recognizerPromise = (async () => {
      const paths = modelPaths();
      await checkModelAvailable(paths);
      const ort = await loadOrt();
      return createRecognizer({
        ort,
        ...paths,
        executionProviders: ["wasm"],
        heads: MODEL_HEADS,
        headDim: MODEL_HEAD_DIM,
      });
    })().catch((err) => {
      // Allow retrying (e.g. after the files are put in place).
      recognizerPromise = null;
      throw err;
    });
  }
  return recognizerPromise;
}

/** Map ASR-related failures to short, actionable messages. */
export function describeAsrError(err: unknown): string {
  const e = err as { name?: string; message?: string };
  if (e && e.name === "NotAllowedError") {
    return "Microphone access was denied. Allow microphone access in your browser and try again.";
  }
  if (e && e.name === "NotFoundError") {
    return "No microphone was found on this device.";
  }
  const message = err instanceof Error ? err.message : String(err);
  if (/Speech model not found/.test(message)) return message;
  if (/decoder|encoder|onnx|tokeniz/i.test(message)) {
    return `Could not load the speech model: ${message}`;
  }
  return `Transcription failed: ${message}`;
}
