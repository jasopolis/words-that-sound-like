import { act, renderHook } from "@testing-library/react";
import {
  describeAsrError,
  toMono16k,
  trimSilence,
  useSpeechToIpa,
} from "../asr";

function sine(n: number, freq: number, sr = 16000, amp = 0.5): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++)
    x[i] = amp * Math.sin((2 * Math.PI * freq * i) / sr);
  return x;
}

describe("toMono16k", () => {
  it("passes 16 kHz mono through unchanged", () => {
    const x = new Float32Array([0.1, -0.2, 0.3]);
    const out = toMono16k([x], 16000);
    [0.1, -0.2, 0.3].forEach((v, i) => expect(out[i]).toBeCloseTo(v, 6));
  });

  it("delay-aligns and averages stereo channels instead of combing them", () => {
    const n = 3200;
    const left = sine(n, 300);
    const delay = 13; // ~0.8 ms at 16 kHz
    const right = new Float32Array(n);
    for (let i = delay; i < n; i++) right[i] = left[i - delay] * 0.8;
    const out = toMono16k([left, right], 16000);
    expect(out.length).toBe(n);
    for (let i = 100; i < n - 100; i++) {
      expect(out[i]).toBeCloseTo(left[i] * 0.9, 1);
    }
  });

  it("falls back to the louder channel when channels are unrelated", () => {
    const n = 1024;
    const quiet = sine(n, 300, 16000, 0.01);
    const loud = sine(n, 1000, 16000, 0.5);
    const out = toMono16k([quiet, loud], 16000);
    for (let i = 0; i < n; i++) expect(out[i]).toBeCloseTo(loud[i], 4);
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

describe("trimSilence", () => {
  it("removes leading and trailing silence with a small margin", () => {
    // 0.4 s silence, 0.2 s tone, 0.4 s silence at 16 kHz.
    const n = 16000;
    const x = new Float32Array(n);
    const tone = sine(3200, 440);
    x.set(tone, 6400);
    const out = trimSilence(x, 16000);
    // 0.2 s tone + 2 * 0.08 s margin = ~0.36 s (plus frame granularity)
    expect(out.length).toBeGreaterThan(4000);
    expect(out.length).toBeLessThan(7000);
    expect(Math.max(...Array.from(out).map(Math.abs))).toBeGreaterThan(0.3);
  });

  it("returns all-silent audio unchanged", () => {
    const x = new Float32Array(3200);
    const out = trimSilence(x, 16000);
    expect(out.length).toBe(3200);
  });

  it("leaves very short clips untouched", () => {
    const x = new Float32Array([0, 0.2, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(trimSilence(x, 16000)).toBe(x);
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

  it("requests raw mono mic audio without browser speech processing", async () => {
    const onResult = jest.fn();
    const { result } = renderHook(() => useSpeechToIpa(onResult));
    await act(async () => {
      await result.current.start();
    });
    const gum = navigator.mediaDevices
      .getUserMedia as unknown as jest.Mock;
    expect(gum).toHaveBeenCalledWith({
      audio: expect.objectContaining({
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      }),
    });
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
