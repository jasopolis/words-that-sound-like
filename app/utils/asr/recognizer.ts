// Browser glue for onnxruntime-web + the IPA model graphs. Everything is
// loaded lazily on first use so none of this (runtime, wasm binaries, model
// weights) touches the initial page bundle, and the multi-megabyte download
// reports byte-accurate progress so the UI can show a progress bar.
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

export type ModelLoadPhase =
  | "tokenizer"
  | "encoder"
  | "decoder"
  | "initializing";

export type ModelLoadProgress = {
  phase: ModelLoadPhase;
  /** Bytes fetched so far, summed over all model files. */
  loadedBytes: number;
  /** Total bytes to fetch; 0 when the server does not report sizes. */
  totalBytes: number;
};

function modelMissingError(url: string): Error {
  return new Error(
    `Speech model not found at ${url}. Run \`node scripts/fetch-asr-model.mjs\` to download the graphs into public/models/, or point NEXT_PUBLIC_ASR_MODEL_BASE at a hosted copy (see README).`,
  );
}

/** HEAD each file: fails fast with a setup hint, and reports the sizes. */
async function probeModelFiles(paths: ReturnType<typeof modelPaths>): Promise<{
  tokenizerBytes: number;
  encoderBytes: number;
  decoderBytes: number;
}> {
  const head = async (url: string): Promise<number> => {
    const res = await fetch(url, { method: "HEAD" });
    if (!res.ok) throw modelMissingError(url);
    return Number(res.headers.get("content-length")) || 0;
  };
  const [tokenizerBytes, encoderBytes, decoderBytes] = await Promise.all([
    head(paths.vocabUrl),
    head(paths.encoderPath),
    head(paths.decoderPath),
  ]);
  return { tokenizerBytes, encoderBytes, decoderBytes };
}

/**
 * Download with progress: streams the response body and reports cumulative
 * byte counts (total stays 0 when content-length is unknown).
 */
async function fetchBuffer(
  url: string,
  onChunk: (loaded: number, total: number) => void,
): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onChunk(buf.length, total || buf.length);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onChunk(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

let recognizerPromise: Promise<Recognizer> | null = null;

export function getRecognizer(
  onProgress?: (progress: ModelLoadProgress) => void,
): Promise<Recognizer> {
  if (!recognizerPromise) {
    recognizerPromise = (async () => {
      const paths = modelPaths();
      const sizes = await probeModelFiles(paths);
      const totalBytes =
        sizes.tokenizerBytes + sizes.encoderBytes + sizes.decoderBytes;

      // Kick the wasm runtime download off in parallel with the graphs.
      const ortPromiseStarted = loadOrt();

      let loadedBytes = 0;
      onProgress?.({ phase: "tokenizer", loadedBytes, totalBytes });
      const tokRes = await fetch(paths.vocabUrl);
      if (!tokRes.ok) throw new Error(`Failed to load tokenizer: ${tokRes.status}`);
      const tok = await tokRes.json();
      loadedBytes += sizes.tokenizerBytes;

      const enc = await fetchBuffer(paths.encoderPath, (loaded) => {
        onProgress?.({
          phase: "encoder",
          loadedBytes: loadedBytes + loaded,
          totalBytes,
        });
      });
      loadedBytes += enc.length;

      const dec = await fetchBuffer(paths.decoderPath, (loaded) => {
        onProgress?.({
          phase: "decoder",
          loadedBytes: loadedBytes + loaded,
          totalBytes,
        });
      });
      loadedBytes += dec.length;

      onProgress?.({ phase: "initializing", loadedBytes, totalBytes });
      const ort = await ortPromiseStarted;
      return createRecognizer({
        ort,
        encoderBuffer: enc,
        decoderBuffer: dec,
        vocab: tok?.model?.vocab,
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
  if (e && e.name === "MicUnavailableError") return message;
  if (/Speech model not found/.test(message)) return message;
  if (/decoder|encoder|onnx|tokeniz/i.test(message)) {
    return `Could not load the speech model: ${message}`;
  }
  return `Transcription failed: ${message}`;
}
