import { act, renderHook } from "@testing-library/react";
import { describeAsrError, toMono16k, useSpeechToIpa } from "../asr";

describe("toMono16k", () => {
  it("passes 16 kHz mono through unchanged", () => {
    const x = new Float32Array([0.1, -0.2, 0.3]);
    const out = toMono16k([x], 16000);
    [0.1, -0.2, 0.3].forEach((v, i) => expect(out[i]).toBeCloseTo(v, 6));
  });

  it("mixes channels down to mono", () => {
    const left = new Float32Array([0.5, 0.5]);
    const right = new Float32Array([-0.5, 0.25]);
    const out = toMono16k([left, right], 16000);
    expect(Array.from(out)).toEqual([0, 0.375]);
  });

  it("resamples to 16 kHz with the right length", () => {
    const n = 4800; // 0.1 s at 48 kHz
    const x = new Float32Array(n).fill(0.25);
    const out = toMono16k([x], 48000);
    expect(out.length).toBe(1600);
    // a constant signal stays constant under linear interpolation
    expect(out[800]).toBeCloseTo(0.25, 6);
  });
});

describe("describeAsrError", () => {
  it("explains missing WebAssembly SIMD support", () => {
    expect(
      describeAsrError(new Error("CompileError: wasm validation error")),
    ).toMatch(/WebAssembly SIMD/);
  });

  it("explains microphone permission failures", () => {
    expect(
      describeAsrError(new Error("NotAllowedError: Permission denied")),
    ).toMatch(/Microphone permission/);
  });

  it("passes other messages through", () => {
    expect(describeAsrError(new Error("boom"))).toBe("boom");
  });
});

// ---------------------------------------------------------------------------
// Recording-flow regression tests (issue: "first few seconds of speech seem
// to be cut off").
//
// The old flow awaited the model download (seconds on first use) between
// opening the mic and starting the recorder, so speech during the download
// was never captured. The hook must instead start capturing as soon as the
// mic opens and let the model load in parallel.
// ---------------------------------------------------------------------------

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage = jest.fn();
  terminate = jest.fn();
  constructor() {
    FakeWorker.instances.push(this);
  }
  say(msg: unknown) {
    this.onmessage?.({ data: msg });
  }
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = () => true;
  mimeType = "audio/webm;codecs=opus";
  state = "inactive";
  stream: unknown;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start = jest.fn(() => {
    this.state = "recording";
  });
  stop = jest.fn(() => {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(8)]) });
    this.onstop?.();
  });
  constructor(stream: unknown) {
    this.stream = stream;
    FakeMediaRecorder.instances.push(this);
  }
}

const fakeAudioBuffer = {
  numberOfChannels: 1,
  sampleRate: 16000,
  length: 160,
  getChannelData: () => new Float32Array(160),
};

class FakeAudioContext {
  state = "suspended";
  resume = jest.fn(async () => {
    this.state = "running";
  });
  decodeAudioData = jest.fn((_buf: ArrayBuffer, ok: (b: unknown) => void) => {
    ok(fakeAudioBuffer);
    return undefined;
  });
  close = jest.fn(async () => {});
}

function installBrowserMocks() {
  FakeWorker.instances = [];
  FakeMediaRecorder.instances = [];
  const stream = { getTracks: () => [{ stop: jest.fn() }] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
  });
  (globalThis as { MediaRecorder?: unknown }).MediaRecorder = FakeMediaRecorder;
  (globalThis as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  // jsdom's Blob predates Blob.arrayBuffer(); every real browser has it.
  const proto = Blob.prototype as unknown as {
    arrayBuffer?: () => Promise<ArrayBuffer>;
  };
  if (typeof proto.arrayBuffer !== "function") {
    proto.arrayBuffer = function (this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result as ArrayBuffer);
        fr.onerror = () => reject(fr.error);
        fr.readAsArrayBuffer(this);
      });
    };
  }
}

async function flushUntil(cond: () => boolean, maxTicks = 100) {
  // FileReader/Blob events land on the macrotask queue, so flush both
  // task kinds while waiting for the hook's async chain to advance.
  for (let i = 0; i < maxTicks && !cond(); i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
  expect(cond()).toBe(true);
}

describe("useSpeechToIpa recording flow", () => {
  beforeEach(() => {
    installBrowserMocks();
  });

  it("starts capturing as soon as the mic opens, without waiting for the model", async () => {
    // The worker never posts "ready": the model is stuck downloading.
    const onResult = jest.fn();
    const { result } = renderHook(() => useSpeechToIpa(onResult));

    // Before the fix this await never resolved: start() blocked on the
    // model download before recorder.start(), so speech during the
    // download was lost (the "first seconds cut off" bug).
    await act(async () => {
      await result.current.start();
    });

    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(FakeMediaRecorder.instances[0].start).toHaveBeenCalled();
    expect(result.current.recording).toBe(true);
  });

  it("transcribes a recording made while the model was still loading", async () => {
    const onResult = jest.fn();
    const { result } = renderHook(() => useSpeechToIpa(onResult));

    // Tap: capture starts immediately, model begins downloading.
    await act(async () => {
      await result.current.start();
    });
    const rec = FakeMediaRecorder.instances[0];
    const worker = FakeWorker.instances[0];
    expect(rec.start).toHaveBeenCalled();

    // The model finishes loading mid-recording.
    await act(async () => {
      worker.say({ type: "ready" });
    });

    // User stops; the stop path decodes, awaits the model, transcribes.
    await act(async () => {
      result.current.stop();
      // Let the async onstop chain advance to the transcribe request.
      await flushUntil(() =>
        (worker.postMessage.mock.calls as unknown as { type: string }[][])
          .some((c) => c[0]?.type === "transcribe"),
      );
    });
    const calls = worker.postMessage.mock.calls as unknown as [
      { type: string; id?: number },
    ][];
    const req = calls.find((c) => c[0].type === "transcribe");
    expect(req).toBeDefined();

    await act(async () => {
      worker.say({ type: "result", id: req?.[0].id, ipa: "tɛst" });
    });
    expect(onResult).toHaveBeenCalledWith("tɛst");
    expect(result.current.status).toBe("idle");
  });
});
