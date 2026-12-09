// On-device speech → IPA recognizer for the Moonshine Streaming Tiny →
// English IPA fine-tune. TypeScript port of the model repo's browser runtime
// (`web/engine.js`), keeping the decoding loop byte-for-byte equivalent so
// the graphs exported by `training/export_onnx.py` run identically here.
//
// Graph contract (mirrors the Starbright/transformers.js moonshine seq2seq
// interface):
//   encoder:  input_values[1, N] f32 -> last_hidden_state[1, S, hidden]
//   decoder: input_ids[1,1] i64, encoder_hidden_states[1,S,hidden],
//            use_cache_branch bool,
//            past_key_values.{i}.decoder.{key,value} [1,H,past,hd],
//            past_key_values.{i}.encoder.{key,value} [1,H,S,hd]
//            -> logits[1,1,vocab], present.{i}.decoder.{key,value},
//               present.{i}.encoder.{key,value}
//   prefill: decoder past tensors are 0-length, encoder past tensors are
//            zero-filled full-length (ignored), use_cache_branch = false
//   decode:  past = previous present, use_cache_branch = true
//
// The onnxruntime-web module is passed in via structural interfaces so this
// file stays unit-testable without the real runtime.

export const SPECIALS = { pad: 0, bos: 1, eos: 2, unk: 3 } as const;

/** Minimal structural view of an ort.Tensor (float32 / int64 / bool). */
export type OrtTensorLike = {
  type: string;
  data: Float32Array | BigInt64Array | Uint8Array | number[] | boolean[];
  dims: number[];
};

/** Minimal structural view of an ort.InferenceSession. */
export type OrtSessionLike = {
  inputNames: readonly string[];
  run(feeds: Record<string, OrtTensorLike>): Promise<Record<string, OrtTensorLike>>;
};

/** Minimal structural view of the onnxruntime-web module. */
export type OrtModuleLike = {
  Tensor: new (
    type: string,
    data: OrtTensorLike["data"],
    dims: number[],
  ) => OrtTensorLike;
  InferenceSession: {
    create(
      path: string,
      options?: unknown,
      executionProviders?: string[],
    ): Promise<OrtSessionLike>;
  };
  SessionOptions?: new () => { addSessionConfigEntry(key: string, value: string): void };
  env: {
    wasm: {
      wasmPaths?: string;
      numThreads?: number;
    };
  };
};

/** char -> id vocabulary, i.e. tokenizer.json's `model.vocab` object. */
export type Vocab = Record<string, number>;

export type CreateRecognizerOptions = {
  ort: OrtModuleLike;
  encoderPath: string;
  decoderPath: string;
  vocabUrl?: string;
  vocab?: Vocab;
  executionProviders?: string[];
  heads?: number;
  headDim?: number;
};

export type TranscribeOptions = {
  maxTokensPerSecond?: number;
  onToken?: (partial: string, step: number) => void;
};

export type TranscribeResult = {
  ipa: string;
  tokens: number;
  seconds: number;
  wallSeconds: number;
  tokensPerSecondOut: number;
  realtimeFactor: number;
};

export type Recognizer = {
  transcribe: (
    samples: Float32Array,
    options?: TranscribeOptions,
  ) => Promise<TranscribeResult>;
  idsToString: (ids: number[]) => string;
};

export async function createRecognizer(
  opts: CreateRecognizerOptions,
): Promise<Recognizer> {
  const ort = opts.ort;

  async function makeSession(
    path: string,
    executionProviders?: string[],
  ): Promise<OrtSessionLike> {
    const eps = executionProviders || ["wasm"];
    // disable_quant_qdq keeps onnxruntime from fusing our hand-rolled
    // DequantizeLinear int8 weights into its (slower, less accurate) 8-bit
    // kernels; compute then stays in fp32, like the Starbright int8 build.
    // Not all builds expose SessionOptions; fall back to plain options.
    try {
      const SessionOptions = ort.SessionOptions;
      if (!SessionOptions) throw new Error("SessionOptions unavailable");
      const so = new SessionOptions();
      try {
        so.addSessionConfigEntry("session.disable_quant_qdq", "1");
      } catch {
        /* ignore */
      }
      return await ort.InferenceSession.create(path, so, eps);
    } catch (e) {
      if (
        String(e).includes("SessionOptions") ||
        String(e).includes("constructor")
      ) {
        return await ort.InferenceSession.create(path, { executionProviders: eps });
      }
      throw e;
    }
  }

  const enc = await makeSession(opts.encoderPath, opts.executionProviders);
  const dec = await makeSession(opts.decoderPath, opts.executionProviders);

  // Decode the tokenizer.json WordLevel vocab (char -> id) from the model dir.
  let vocab: Vocab | null = null;
  if (opts.vocabUrl) {
    const res = await fetch(opts.vocabUrl);
    if (!res.ok) throw new Error(`Failed to load tokenizer: ${res.status}`);
    const tok = await res.json();
    vocab = tok.model.vocab as Vocab;
  } else if (opts.vocab) {
    vocab = opts.vocab;
  }
  if (!vocab) throw new Error("No tokenizer vocabulary provided");

  const idToChar = new Map<number, string>(
    Object.entries(vocab).map(([c, id]) => [Number(id), c]),
  );

  const numPast = dec.inputNames.length - 3;
  const heads = opts.heads || 8;
  const headDim = opts.headDim || 40;
  const eos = SPECIALS.eos;

  function idsToString(ids: number[]): string {
    let out = "";
    for (const id of ids) {
      const ch = idToChar.get(id);
      if (ch !== undefined && id > SPECIALS.unk) out += ch;
    }
    return out;
  }

  async function transcribe(
    samples: Float32Array,
    { maxTokensPerSecond = 20.0, onToken }: TranscribeOptions = {},
  ): Promise<TranscribeResult> {
    const t0 = performance.now();
    const seconds = samples.length / 16000;
    const maxTokens = Math.max(16, Math.ceil(seconds * maxTokensPerSecond) + 16);

    const encOut = await enc.run({
      input_values: new ort.Tensor("float32", samples, [1, samples.length]),
    });
    const ehs = encOut.last_hidden_state;
    const S = ehs.dims[1];

    const feeds: Record<string, OrtTensorLike> = {
      input_ids: new ort.Tensor(
        "int64",
        BigInt64Array.from([BigInt(SPECIALS.bos)]),
        [1, 1],
      ),
      encoder_hidden_states: ehs,
      use_cache_branch: new ort.Tensor("bool", [false], []),
    };
    const empty = new ort.Tensor(
      "float32",
      new Float32Array(0),
      [1, heads, 0, headDim],
    );
    const zeroEnc = new ort.Tensor(
      "float32",
      new Float32Array(heads * S * headDim),
      [1, heads, S, headDim],
    );
    for (let i = 0; i < numPast / 4; i++) {
      feeds[`past_key_values.${i}.decoder.key`] = empty;
      feeds[`past_key_values.${i}.decoder.value`] = empty;
      feeds[`past_key_values.${i}.encoder.key`] = zeroEnc;
      feeds[`past_key_values.${i}.encoder.value`] = zeroEnc;
    }

    const ids: number[] = [];
    let past: Record<string, OrtTensorLike> | null = null;
    for (let step = 0; step < maxTokens; step++) {
      const out = await dec.run(feeds);
      const logits = out.logits.data as Float32Array; // [1, 1, vocab]
      let best = 0;
      for (let i = 1; i < logits.length; i++)
        if (logits[i] > logits[best]) best = i;
      if (best === eos) break;
      ids.push(best);
      if (onToken) onToken(idsToString(ids), step);
      // rebuild feeds for the next decode step
      feeds.input_ids = new ort.Tensor(
        "int64",
        BigInt64Array.from([BigInt(best)]),
        [1, 1],
      );
      feeds.use_cache_branch = new ort.Tensor("bool", [true], []);
      past = out;
      for (let i = 0; i < numPast / 4; i++) {
        feeds[`past_key_values.${i}.decoder.key`] =
          past[`present.${i}.decoder.key`];
        feeds[`past_key_values.${i}.decoder.value`] =
          past[`present.${i}.decoder.value`];
        feeds[`past_key_values.${i}.encoder.key`] =
          past[`present.${i}.encoder.key`];
        feeds[`past_key_values.${i}.encoder.value`] =
          past[`present.${i}.encoder.value`];
      }
    }
    const dt = (performance.now() - t0) / 1000;
    return {
      ipa: idsToString(ids),
      tokens: ids.length,
      seconds,
      wallSeconds: dt,
      tokensPerSecondOut: ids.length / Math.max(1e-6, dt),
      realtimeFactor: seconds / Math.max(1e-6, dt),
    };
  }

  return { transcribe, idsToString };
}

/** Structural view of the pieces of an AudioBuffer we need. */
export type AudioBufferLike = {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
};

// Resample an AudioBuffer-ish {channels, sampleRate} to mono 16 kHz float32.
export function toMono16k(audioBuffer: AudioBufferLike): Float32Array {
  const target = 16000;
  const chs = audioBuffer.numberOfChannels;
  const sr = audioBuffer.sampleRate;
  const n = audioBuffer.length;
  // mono mixdown
  const mono = new Float32Array(n);
  for (let c = 0; c < chs; c++) {
    const data = audioBuffer.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += data[i] / chs;
  }
  if (sr === target) return mono;
  const outLen = Math.max(1, Math.round((n * target) / sr));
  const out = new Float32Array(outLen);
  const step = (n - 1) / Math.max(1, outLen - 1);
  for (let i = 0; i < outLen; i++) {
    const pos = i * step;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const i1 = Math.min(n - 1, i0 + 1);
    out[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
  }
  return out;
}
