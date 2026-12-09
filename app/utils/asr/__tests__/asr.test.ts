import {
  checkModelFiles,
  describeAsrError,
  getModelBaseUrl,
  modelPaths,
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

describe("checkModelFiles", () => {
  const ORIGINAL_FETCH = global.fetch;

  afterEach(() => {
    global.fetch = ORIGINAL_FETCH;
  });

  it("resolves when the encoder graph is reachable", async () => {
    const fetchMock = jest.fn(async () => ({ ok: true }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(checkModelFiles()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/models/encoder_model_quantized.onnx",
      { method: "HEAD" },
    );
  });

  it("rejects with the setup hint when the graphs are missing", async () => {
    global.fetch = jest.fn(
      async () => ({ ok: false, status: 404 }),
    ) as unknown as typeof fetch;
    await expect(checkModelFiles()).rejects.toThrow(
      /Speech model not found[\s\S]*fetch-asr-model\.mjs/,
    );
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

  it("cancel releases the stream without resolving audio", async () => {
    const recording = await startMicRecording();
    recording.cancel();
    expect(FakeRecorder.instances[0].state).toBe("inactive");
  });
});
