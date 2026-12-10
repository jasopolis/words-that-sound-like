import {
  createRecognizer,
  toMono16k,
  type OrtModuleLike,
  type OrtSessionLike,
  type OrtTensorLike,
  type Vocab,
} from "../engine";

// ---------------------------------------------------------------------------
// Fakes for the onnxruntime module + the two ONNX sessions. These replicate
// the graph contract the exported encoder/decoder follow (see engine.ts):
// prefill gets 0-length decoder pasts and full-length zero encoder pasts
// with use_cache_branch=false, decode steps get the previous present tensors
// with use_cache_branch=true.

const HEADS = 8;
const HEAD_DIM = 40;
const ENC_FRAMES = 5; // encoder output frames for a dummy clip

const layerPairs = (kind: "past_key_values" | "present") =>
  Array.from({ length: 6 }, (_, i) =>
    [
      "decoder.key",
      "decoder.value",
      "encoder.key",
      "encoder.value",
    ].map((p) => `${kind}.${i}.${p}`),
  ).flat();

const PAST = layerPairs("past_key_values");
const PRESENT = layerPairs("present");

type Feeds = Record<string, OrtTensorLike>;

type FakeOrtOptions = {
  /** Per-step argmax token ids; the last entry repeats if steps run long. */
  logitsScript: number[];
  /** Vocab ids -> chars used by idsToString. */
  vocab: Vocab;
};

function makeFakeOrt({ logitsScript, vocab }: FakeOrtOptions): {
  ort: OrtModuleLike;
  encoderRuns: Feeds[];
  decoderRuns: Feeds[];
  decoderOutputs: Record<string, OrtTensorLike>[];
  createCalls: { source: string | Uint8Array; options: unknown }[];
} {
  const encoderRuns: Feeds[] = [];
  const decoderRuns: Feeds[] = [];
  const decoderOutputs: Record<string, OrtTensorLike>[] = [];

  const encoder: OrtSessionLike = {
    inputNames: ["input_values"],
    run: async (feeds: Feeds) => {
      // The engine mutates a single feeds object between steps; snapshot it.
      encoderRuns.push({ ...feeds });
      return {
        last_hidden_state: {
          type: "float32",
          data: new Float32Array(ENC_FRAMES * 320),
          dims: [1, ENC_FRAMES, 320],
        },
      };
    },
  };

  const decoder: OrtSessionLike = {
    inputNames: ["input_ids", "encoder_hidden_states", "use_cache_branch", ...PAST],
    run: async (feeds: Feeds) => {
      const step = decoderRuns.length;
      // The engine mutates a single feeds object between steps; snapshot it.
      decoderRuns.push({ ...feeds });

      const ids = Object.values(vocab);
      const vocabSize = Math.max(...ids) + 1;
      const best = logitsScript[Math.min(step, logitsScript.length - 1)];
      const logits = new Float32Array(vocabSize);
      for (let i = 0; i < vocabSize; i++) logits[i] = i === best ? 10 : 0;
      const out: Record<string, OrtTensorLike> = {
        logits: { type: "float32", data: logits, dims: [1, 1, vocabSize] },
      };
      for (const name of PRESENT) {
        out[name] = {
          type: "float32",
          data: new Float32Array(HEADS * (step + 1) * HEAD_DIM),
          dims: [1, HEADS, step + 1, HEAD_DIM],
        };
      }
      decoderOutputs.push(out);
      return out;
    },
  };

  const createCalls: { source: string | Uint8Array; options: unknown }[] = [];
  const ort: OrtModuleLike = {
    Tensor: class {
      constructor(
        public type: string,
        public data: OrtTensorLike["data"],
        public dims: number[],
      ) {}
    } as unknown as OrtModuleLike["Tensor"],
    InferenceSession: {
      // The engine always creates the encoder first, then the decoder.
      create: async (source: string | Uint8Array, options?: unknown) => {
        const session = createCalls.length === 0 ? encoder : decoder;
        createCalls.push({ source, options });
        return session;
      },
    },
    env: { wasm: {} },
  };

  return { ort, encoderRuns, decoderRuns, decoderOutputs, createCalls };
}

const VOCAB: Vocab = {
  "<pad>": 0,
  "<s>": 1,
  "</s>": 2,
  "<unk>": 3,
  a: 4,
  b: 5,
};

describe("createRecognizer greedy loop", () => {
  it("runs prefill then decode steps, wiring the KV cache through", async () => {
    const { ort, encoderRuns, decoderRuns, decoderOutputs } = makeFakeOrt({
      vocab: VOCAB,
      // "a", "b", then EOS
      logitsScript: [4, 5, 2],
    });
    const rec = await createRecognizer({
      ort,
      encoderPath: "encoder_model.onnx",
      decoderPath: "decoder_model_merged.onnx",
      vocab: VOCAB,
      heads: HEADS,
      headDim: HEAD_DIM,
    });

    const samples = new Float32Array(16000); // 1 second of audio
    const partials: string[] = [];
    const result = await rec.transcribe(samples, {
      onToken: (partial) => partials.push(partial),
    });

    // Encoder got the raw clip.
    expect(encoderRuns).toHaveLength(1);
    expect(encoderRuns[0].input_values.dims).toEqual([1, 16000]);
    expect(encoderRuns[0].input_values.type).toBe("float32");

    // Prefill + one decode step per emitted token + the EOS step.
    expect(decoderRuns).toHaveLength(3);

    // Prefill feeds: BOS, cache branch off, empty decoder pasts,
    // zero-filled full-length encoder pasts.
    const prefill = decoderRuns[0];
    expect(prefill.input_ids.data).toEqual(BigInt64Array.from([BigInt(1)]));
    expect(prefill.use_cache_branch.data).toEqual([false]);
    expect(prefill[`past_key_values.0.decoder.key`].dims).toEqual([
      1, HEADS, 0, HEAD_DIM,
    ]);
    expect(prefill[`past_key_values.5.encoder.value`].dims).toEqual([
      1, HEADS, ENC_FRAMES, HEAD_DIM,
    ]);
    expect(
      (prefill[`past_key_values.0.encoder.key`].data as Float32Array).every(
        (v) => v === 0,
      ),
    ).toBe(true);

    // Decode step feeds: last token, cache branch on, pasts wired to the
    // previous step's present tensors.
    const step1 = decoderRuns[1];
    expect(step1.input_ids.data).toEqual(BigInt64Array.from([BigInt(4)]));
    expect(step1.use_cache_branch.data).toEqual([true]);
    for (const name of PAST) {
      const presentName = name.replace("past_key_values", "present");
      expect(step1[name]).toBe(decoderOutputs[0][presentName]);
    }

    // Greedy argmax -> IPA string, with partial callbacks.
    expect(result.ipa).toBe("ab");
    expect(result.tokens).toBe(2);
    expect(result.seconds).toBe(1);
    expect(partials).toEqual(["a", "ab"]);
    expect(result.realtimeFactor).toBeGreaterThan(0);
  });

  it("caps the token budget from the clip length", async () => {
    const { ort, decoderRuns } = makeFakeOrt({
      vocab: VOCAB,
      // Never EOS.
      logitsScript: [4],
    });
    const rec = await createRecognizer({
      ort,
      encoderPath: "encoder_model.onnx",
      decoderPath: "decoder_model_merged.onnx",
      vocab: VOCAB,
      heads: HEADS,
      headDim: HEAD_DIM,
    });

    const samples = new Float32Array(16000);
    // 1 s * 20 tokens/s + 16 = 36
    const result = await rec.transcribe(samples, { maxTokensPerSecond: 20 });

    expect(result.tokens).toBe(36);
    expect(decoderRuns).toHaveLength(36);
    expect(result.ipa).toBe("a".repeat(36));
  });

  it("creates sessions from pre-fetched bytes (the progress-enabled path)", async () => {
    const { ort, createCalls } = makeFakeOrt({
      vocab: VOCAB,
      logitsScript: [4, 2],
    });
    const rec = await createRecognizer({
      ort,
      encoderBuffer: new Uint8Array([1, 2, 3]),
      decoderBuffer: new Uint8Array([4, 5]),
      vocab: VOCAB,
      heads: HEADS,
      headDim: HEAD_DIM,
    });

    const result = await rec.transcribe(new Float32Array(16000));
    expect(result.ipa).toBe("a");

    // The fetched bytes go straight to session creation, in order.
    expect(createCalls).toHaveLength(2);
    expect(createCalls[0].source).toEqual(new Uint8Array([1, 2, 3]));
    expect(createCalls[1].source).toEqual(new Uint8Array([4, 5]));
    // Plain-options form carries the int8 session config the reference demo
    // sets via SessionOptions.addSessionConfigEntry.
    expect(createCalls[0].options).toEqual({
      executionProviders: ["wasm"],
      extra: { session: { disable_quant_qdq: "1" } },
    });
  });

  it("requires an encoder and decoder graph (path or bytes)", async () => {
    const { ort } = makeFakeOrt({ vocab: VOCAB, logitsScript: [4] });
    await expect(
      createRecognizer({
        ort,
        vocab: VOCAB,
      }),
    ).rejects.toThrow(/encoder and decoder/);
  });

  it("skips special tokens when stringifying ids", async () => {
    const { ort } = makeFakeOrt({ vocab: VOCAB, logitsScript: [4] });
    const rec = await createRecognizer({
      ort,
      encoderPath: "encoder_model.onnx",
      decoderPath: "decoder_model_merged.onnx",
      vocab: VOCAB,
    });

    // pad/bos/eos/unk must not leak into the transcript.
    expect(rec.idsToString([1, 4, 3, 5, 0, 2])).toBe("ab");
  });

  it("loads the vocabulary from tokenizer.json when given a URL", async () => {
    const { ort } = makeFakeOrt({ vocab: VOCAB, logitsScript: [4, 2] });
    const originalFetch = global.fetch;
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ model: { vocab: VOCAB } }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const rec = await createRecognizer({
        ort,
        encoderPath: "encoder_model.onnx",
        decoderPath: "decoder_model_merged.onnx",
        vocabUrl: "models/tokenizer.json",
      });
      const result = await rec.transcribe(new Float32Array(16000));
      expect(result.ipa).toBe("a");
      expect(fetchMock).toHaveBeenCalledWith("models/tokenizer.json");
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("rejects a tokenizer fetch that does not resolve", async () => {
    const { ort } = makeFakeOrt({ vocab: VOCAB, logitsScript: [4] });
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
    try {
      await expect(
        createRecognizer({
          ort,
          encoderPath: "encoder_model.onnx",
          decoderPath: "decoder_model_merged.onnx",
          vocabUrl: "models/tokenizer.json",
        }),
      ).rejects.toThrow("Failed to load tokenizer: 404");
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe("toMono16k", () => {
  const buffer = (
    channels: Float32Array[],
    sampleRate: number,
  ) => ({
    numberOfChannels: channels.length,
    sampleRate,
    length: channels[0].length,
    getChannelData: (c: number) => channels[c],
  });

  it("mixes stereo down to mono at 16 kHz without resampling", () => {
    const out = toMono16k(
      buffer([new Float32Array([1, -1, 4]), new Float32Array([0.5, 0.5, 6])], 16000),
    );
    expect(Array.from(out)).toEqual([0.75, -0.25, 5]);
  });

  it("resamples 48 kHz to 16 kHz with endpoints preserved", () => {
    const n = 48;
    const ramp = new Float32Array(n);
    for (let i = 0; i < n; i++) ramp[i] = i;
    const out = toMono16k(buffer([ramp], 48000));
    expect(out.length).toBe(16);
    expect(out[0]).toBeCloseTo(0);
    expect(out[15]).toBeCloseTo(47);
    // Linear ramp stays monotonic under linear interpolation.
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThanOrEqual(out[i - 1]);
  });

  it("upsamples 8 kHz to 16 kHz", () => {
    const out = toMono16k(buffer([new Float32Array([0, 1, 0, 1])], 8000));
    expect(out.length).toBe(8);
    expect(out[0]).toBeCloseTo(0);
    // Linear interpolation across index positions: out[1] sits 3/7 of the
    // way between the first two source samples.
    expect(out[1]).toBeCloseTo(3 / 7);
  });

  it("handles a single-sample clip", () => {
    const out = toMono16k(buffer([new Float32Array([0.25])], 48000));
    expect(out.length).toBe(1);
    expect(out[0]).toBeCloseTo(0.25);
  });
});
