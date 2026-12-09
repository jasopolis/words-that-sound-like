import {
  describeAsrError,
  getModelBaseUrl,
  modelPaths,
  type ModelLoadProgress,
} from "../recognizer";
import { isTranscribeSupported, transcriptionToQuery } from "../query";
import { startMicRecording, MicUnavailableError } from "../recorder";
import type { AudioBufferLike } from "../engine";

describe("recognizer model paths", () => {
  const ORIGINAL_BASE = process.env.NEXT_PUBLIC_ASR_MODEL_BASE;

  afterEach(() => {
    if (ORIGINAL_BASE === undefined) {
      delete process.env.NEXT_PUBLIC_ASR_MODEL_BASE;
    } else {
      process.env.NEXT_PUBLIC_ASR_MODEL_BASE = ORIGINAL_BASE;
    }
  });

  it("defaults to the local public/models directory", () => {
    delete process.env.NEXT_PUBLIC_ASR_MODEL_BASE;
    expect(getModelBaseUrl()).toBe("/models/");
    expect(modelPaths()).toEqual({
      encoderPath: "/models/encoder_model_quantized.onnx",
      decoderPath: "/models/decoder_model_merged_quantized.onnx",
      vocabUrl: "/models/tokenizer.json",
    });
  });

  it("honours NEXT_PUBLIC_ASR_MODEL_BASE and normalizes the trailing slash", () => {
    process.env.NEXT_PUBLIC_ASR_MODEL_BASE =
      "https://example.com/ipa-model";
    expect(getModelBaseUrl()).toBe("https://example.com/ipa-model/");
    expect(modelPaths().vocabUrl).toBe(
      "https://example.com/ipa-model/tokenizer.json",
    );
  });
});

// The recognizer loads onnxruntime-web dynamically; mock the module so the
// loading pipeline can be exercised without the real wasm runtime. The
// factory must be self-contained (jest.mock is hoisted).
jest.mock("onnxruntime-web", () => {
  const names = ["input_ids", "encoder_hidden_states", "use_cache_branch"];
  for (let i = 0; i < 6; i++) {
    for (const part of [
      "decoder.key",
      "decoder.value",
      "encoder.key",
      "encoder.value",
    ]) {
      names.push(`past_key_values.${i}.${part}`);
    }
  }
  return {
    Tensor: class {
      constructor(
        public type: string,
        public data: unknown,
        public dims: number[],
      ) {}
    },
    InferenceSession: {
      create: async () => ({
        inputNames: names,
        run: async () => ({
          logits: {
            type: "float32",
            data: new Float32Array(4),
            dims: [1, 1, 4],
          },
        }),
      }),
    },
    env: { wasm: {} },
  };
});

describe("getRecognizer model loading", () => {
  const ORIGINAL_FETCH = global.fetch;
  let asr: typeof import("../recognizer");

  beforeEach(async () => {
    // Fresh module state per test (the recognizer is a cached singleton).
    jest.resetModules();
    asr = await import("../recognizer");
  });

  afterEach(() => {
    global.fetch = ORIGINAL_FETCH;
  });

  const streamBody = (chunkSizes: number[]) => {
    let sent = 0;
    return {
      getReader: () => ({
        read: async () =>
          sent < chunkSizes.length
            ? { done: false, value: new Uint8Array(chunkSizes[sent++]) }
            : { done: true },
      }),
    };
  };

  it("downloads the graphs with cumulative progress, then caches", async () => {
    const progress: ModelLoadProgress[] = [];
    const fetchMock = jest.fn(
      async (url: string, init?: { method?: string }) => {
        const method = init?.method ?? "GET";
        if (method === "HEAD") {
          const size = url.includes("tokenizer")
            ? "50"
            : url.includes("encoder")
              ? "100"
              : "200";
          return { ok: true, headers: { get: () => size } };
        }
        if (url.includes("tokenizer")) {
          return {
            ok: true,
            json: async () => ({
              model: {
                vocab: { "<pad>": 0, "<s>": 1, "</s>": 2, "<unk>": 3, a: 4 },
              },
            }),
          };
        }
        const total = url.includes("encoder") ? "100" : "200";
        // GET content-length matches the HEAD-reported size per file.
        return {
          ok: true,
          headers: { get: () => total },
          body: url.includes("encoder")
            ? streamBody([30, 30, 40])
            : streamBody([60, 60, 40, 40]),
        };
      },
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const recognizer = await asr.getRecognizer((p) => progress.push({ ...p }));

    expect(typeof recognizer.transcribe).toBe("function");
    const phases = progress.map((p) => p.phase);
    expect(phases[0]).toBe("tokenizer");
    expect(phases).toContain("encoder");
    expect(phases).toContain("decoder");
    // Finishes at 100% with all bytes accounted for.
    expect(progress[progress.length - 1]).toEqual({
      phase: "initializing",
      loadedBytes: 350, // tokenizer 50 + encoder 100 + decoder 200
      totalBytes: 350,
    });
    // Byte counts are cumulative and monotonic across files.
    for (let i = 1; i < progress.length; i++) {
      expect(progress[i].loadedBytes).toBeGreaterThanOrEqual(
        progress[i - 1].loadedBytes,
      );
    }
    // One progress event per streamed chunk of each graph.
    expect(
      progress.filter((p) => p.phase === "encoder").map((p) => p.loadedBytes),
    ).toEqual([80, 110, 150]);
    expect(
      progress.filter((p) => p.phase === "decoder").map((p) => p.loadedBytes),
    ).toEqual([210, 270, 310, 350]);

    // Cached: a second call returns the same instance without refetching.
    const fetchCount = fetchMock.mock.calls.length;
    const again = await asr.getRecognizer();
    expect(again).toBe(recognizer);
    expect(fetchMock.mock.calls.length).toBe(fetchCount);
  });

  it("reports unknown totals as zero instead of a broken percent", async () => {
    const progress: ModelLoadProgress[] = [];
    const fetchMock = jest.fn(
      async (url: string, init?: { method?: string }) => {
        const method = init?.method ?? "GET";
        const headers = { get: () => "" };
        if (method === "HEAD") return { ok: true, headers };
        if (url.includes("tokenizer")) {
          return {
            ok: true,
            headers,
            json: async () => ({ model: { vocab: { a: 4 } } }),
          };
        }
        return { ok: true, headers, body: streamBody([10, 10]) };
      },
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await asr.getRecognizer((p) => progress.push({ ...p }));
    expect(progress.every((p) => p.totalBytes === 0)).toBe(true);
    // Chunk-level byte counts still accumulate across files.
    const decoderEvents = progress.filter((p) => p.phase === "decoder");
    expect(decoderEvents.map((p) => p.loadedBytes)).toEqual([30, 40]);
  });

  it("rejects with the setup hint when the graphs are missing", async () => {
    global.fetch = jest.fn(
      async () => ({ ok: false, status: 404, headers: { get: () => "0" } }),
    ) as unknown as typeof fetch;

    await expect(asr.getRecognizer()).rejects.toThrow(
      /Speech model not found[\s\S]*fetch-asr-model\.mjs/,
    );
    // The failure resets the cache so the user can retry after fixing it.
    const probe = jest.fn(
      async () => ({ ok: false, status: 404, headers: { get: () => "0" } }),
    );
    global.fetch = probe as unknown as typeof fetch;
    await expect(asr.getRecognizer()).rejects.toThrow(/Speech model not found/);
    expect(probe.mock.calls.length).toBeGreaterThan(0);
  });
});

describe("describeAsrError", () => {
  it("explains denied microphone access", () => {
    const err = new Error("The request is not allowed");
    err.name = "NotAllowedError";
    expect(describeAsrError(err)).toMatch(/Microphone access was denied/);
  });

  it("reports missing microphones", () => {
    const err = new Error("Requested device not found");
    err.name = "NotFoundError";
    expect(describeAsrError(err)).toMatch(/No microphone/);
  });

  it("passes through the model-location hint verbatim", () => {
    const message =
      "Speech model not found at /models/encoder_model_quantized.onnx. Run `node scripts/fetch-asr-model.mjs`.";
    expect(describeAsrError(new Error(message))).toBe(message);
  });

  it("passes through recorder support errors verbatim", () => {
    const message = "Audio recording is not supported in this browser.";
    expect(describeAsrError(new MicUnavailableError(message))).toBe(message);
  });

  it("groups loading failures separately from generic ones", () => {
    expect(
      describeAsrError(new Error("invalid protobuf for encoder_model.onnx")),
    ).toMatch(/Could not load the speech model/);
    expect(describeAsrError(new Error("boom"))).toMatch(
      /Transcription failed: boom/,
    );
  });
});

describe("transcription search integration", () => {
  it("wraps raw model IPA in slashes for the search input", () => {
    expect(transcriptionToQuery("wˈɑtɚ")).toBe("/wˈɑtɚ/");
    expect(transcriptionToQuery("  bɹˈɛd ")).toBe("/bɹˈɛd/");
  });

  it("returns null when no speech was detected", () => {
    expect(transcriptionToQuery("")).toBeNull();
    expect(transcriptionToQuery("   ")).toBeNull();
  });

  it("only offers transcription for English dictionaries", () => {
    expect(isTranscribeSupported("en_US")).toBe(true);
    expect(isTranscribeSupported("en_UK")).toBe(true);
    expect(isTranscribeSupported("fr_FR")).toBe(false);
    expect(isTranscribeSupported("ja")).toBe(false);
  });
});

describe("startMicRecording", () => {
  it("fails with a clear message when the browser has no media capture", async () => {
    await expect(startMicRecording()).rejects.toBeInstanceOf(
      MicUnavailableError,
    );
  });
});

describe("recording pipeline", () => {
  class FakeRecorder {
    static instances: FakeRecorder[] = [];
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    payload: Blob;

    constructor() {
      this.payload = new Blob([new Uint8Array([1, 2, 3])]);
      FakeRecorder.instances.push(this);
    }

    start() {
      this.state = "recording";
    }

    stop() {
      if (this.state === "inactive") return;
      this.state = "inactive";
      this.ondataavailable?.({ data: this.payload });
      this.onstop?.();
    }
  }

  const fakeBuffer = (): AudioBufferLike => ({
    numberOfChannels: 2,
    sampleRate: 48000,
    length: 48,
    getChannelData: (c: number) => {
      const data = new Float32Array(48);
      for (let i = 0; i < 48; i++) data[i] = c === 0 ? i : i / 2;
      return data;
    },
  });

  class FakeAudioContext {
    close() {
      return Promise.resolve();
    }
    decodeAudioData() {
      return Promise.resolve(fakeBuffer());
    }
  }

  beforeEach(() => {
    FakeRecorder.instances = [];
    Object.defineProperty(globalThis, "MediaRecorder", {
      configurable: true,
      writable: true,
      value: FakeRecorder,
    });
    Object.defineProperty(globalThis, "AudioContext", {
      configurable: true,
      writable: true,
      value: FakeAudioContext,
    });
    Object.defineProperty(globalThis.navigator, "mediaDevices", {
      configurable: true,
      writable: true,
      value: {
        getUserMedia: async () =>
          ({ getTracks: () => [] }) as unknown as MediaStream,
      },
    });
    // jsdom's Blob lacks Blob.prototype.arrayBuffer (standard in browsers);
    // provide it so the decode step can run.
    const blobProto = Blob.prototype as unknown as Record<string, unknown>;
    if (typeof blobProto.arrayBuffer !== "function") {
      blobProto.arrayBuffer = function () {
        return Promise.resolve(new ArrayBuffer(0));
      };
    }
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).MediaRecorder;
    delete (globalThis as Record<string, unknown>).AudioContext;
    delete (globalThis.navigator as unknown as Record<string, unknown>)
      .mediaDevices;
  });

  it("records, decodes and resamples to mono 16 kHz", async () => {
    const recording = await startMicRecording();
    const recorder = FakeRecorder.instances[0];
    expect(recorder.state).toBe("recording");

    // Stop() finalizes the recorder, which flushes the chunk, decodes it
    // and resamples to the model's input format.
    const samples = await recording.stop();

    // 48 kHz stereo, 48 frames -> mono mixdown -> 16 samples at 16 kHz.
    expect(samples.length).toBe(16);
    // First frame mixes both channels: (0 + 0)/2.
    expect(samples[0]).toBeCloseTo(0);
  });

  it("auto-stops at the configured maximum duration", async () => {
    const recording = await startMicRecording(0.05);
    const recorder = FakeRecorder.instances[0];
    expect(recorder.state).toBe("recording");

    // Wait past the cap: the auto-stop timer finalizes the recorder.
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(recorder.state).toBe("inactive");

    const samples = await recording.stop();
    expect(samples.length).toBe(16);
  });

  it("notifies via onAutoStop when the duration cap fires", async () => {
    let autoStopped = false;
    const recording = await startMicRecording(0.05, () => {
      autoStopped = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(autoStopped).toBe(true);
    // The finalized recording still yields its samples.
    const samples = await recording.stop();
    expect(samples.length).toBe(16);
  });

  it("does not call onAutoStop when the user stops first", async () => {
    let autoStopped = false;
    const recording = await startMicRecording(60, () => {
      autoStopped = true;
    });

    await recording.stop();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(autoStopped).toBe(false);
    recording.cancel(); // clears the pending cap timer
  });

  it("cancel releases the stream without resolving audio", async () => {
    const recording = await startMicRecording();
    recording.cancel();
    expect(FakeRecorder.instances[0].state).toBe("inactive");
  });
});
