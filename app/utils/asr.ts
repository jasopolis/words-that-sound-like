import { useCallback, useEffect, useRef, useState } from "react";

export type AsrStatus =
  | "idle"
  | "loading"
  | "recording"
  | "transcribing"
  | "error";

export type ModelState = "unknown" | "downloading" | "ready";

export type ModelProgress = { loadedBytes: number; totalBytes: number };

type WorkerReply =
  | { type: "ready" }
  | { type: "progress"; loadedBytes: number; totalBytes: number }
  | { type: "result"; id: number; ipa: string }
  | { type: "error"; message: string };

export const MAX_RECORDING_SECONDS = 3;

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

// Mic/CV audio at an arbitrary rate -> mono 16 kHz f32 (linear resample).
export function toMono16k(
  channelData: Float32Array[],
  sampleRate: number,
): Float32Array {
  const chs = channelData.length;
  const n = channelData[0].length;
  const mono = new Float32Array(n);
  for (let c = 0; c < chs; c++) {
    const d = channelData[c];
    for (let i = 0; i < n; i++) mono[i] += d[i] / chs;
  }
  if (sampleRate === 16000) return mono;
  const outLen = Math.max(1, Math.round((n * 16000) / sampleRate));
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

export function describeAsrError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/webassembly|compileerror|simd|magic word/i.test(msg)) {
    return "This browser can't run the speech model (WebAssembly SIMD is required). Try updating your browser.";
  }
  if (/permission|denied|notallowed/i.test(msg)) {
    return "Microphone permission was denied.";
  }
  if (/not found|404/i.test(msg)) {
    return "The speech model could not be loaded. Check your connection and try again.";
  }
  return msg || "Could not transcribe audio.";
}

// Safari supports the callback form of decodeAudioData on older versions.
function decodeAudio(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, reject);
    if (p && typeof p.then === "function") p.then(resolve, reject);
  });
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m));
}

/**
 * Records one spoken word and transcribes it to IPA with the local CTC model
 * (wasm engine in a worker, weights cached after the first use).
 *
 * On first use `start()` downloads the model (progress is exposed) and begins
 * recording as soon as it is ready. If the model is already loaded it records
 * immediately.
 */
export function useSpeechToIpa(onResult: (ipa: string) => void) {
  const [status, setStatus] = useState<AsrStatus>("idle");
  const [modelState, setModelState] = useState<ModelState>("unknown");
  const [progress, setProgress] = useState<ModelProgress | null>(null);
  const [error, setError] = useState("");
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef<Promise<void> | null>(null);
  const pendingRef = useRef<{
    resolve: (ipa: string) => void;
    reject: (err: Error) => void;
  } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startingRef = useRef(false);
  const requestIdRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const ensureWorker = useCallback(() => {
    if (!workerRef.current) {
      const worker = new Worker("/runtime/asr-worker.js", {
        type: "module",
      });
      worker.onmessage = (e: MessageEvent<WorkerReply>) => {
        const msg = e.data;
        if (msg.type === "progress") {
          setProgress({
            loadedBytes: msg.loadedBytes,
            totalBytes: msg.totalBytes,
          });
        } else if (msg.type === "result") {
          pendingRef.current?.resolve(msg.ipa);
          pendingRef.current = null;
        } else if (msg.type === "error") {
          pendingRef.current?.reject(new Error(msg.message));
          pendingRef.current = null;
        }
      };
      workerRef.current = worker;
    }
    if (!readyRef.current) {
      const worker = workerRef.current;
      setModelState("downloading");
      setProgress(null);
      readyRef.current = new Promise<void>((resolve, reject) => {
        const onMessage = (e: MessageEvent<WorkerReply>) => {
          if (e.data.type === "ready") {
            worker.removeEventListener("message", onMessage);
            setModelState("ready");
            setProgress(null);
            resolve();
          } else if (e.data.type === "error") {
            worker.removeEventListener("message", onMessage);
            readyRef.current = null;
            setModelState("unknown");
            setProgress(null);
            reject(new Error(e.data.message));
          }
        };
        worker.addEventListener("message", onMessage);
        worker.postMessage({ type: "init" });
      });
    }
    return readyRef.current;
  }, []);

  const transcribe = useCallback((audio: Float32Array) => {
    return new Promise<string>((resolve, reject) => {
      pendingRef.current = { resolve, reject };
      const id = ++requestIdRef.current;
      workerRef.current?.postMessage(
        { type: "transcribe", id, audio: audio.buffer },
        [audio.buffer],
      );
    });
  }, []);

  const stop = useCallback(() => {
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    recorderRef.current?.stop();
  }, []);

  const beginRecording = useCallback(
    (stream: MediaStream) => {
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        recorderRef.current = null;
        try {
          setStatus("transcribing");
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const ctx = audioCtxRef.current ?? new AudioContext();
          audioCtxRef.current = ctx;
          if (ctx.state === "suspended") await ctx.resume();
          const decoded = await decodeAudio(ctx, await blob.arrayBuffer());
          const channels = Array.from(
            { length: decoded.numberOfChannels },
            (_, i) => decoded.getChannelData(i),
          );
          const ipa = await transcribe(toMono16k(channels, decoded.sampleRate));
          onResultRef.current(ipa);
          setStatus("idle");
        } catch (err) {
          console.error(err);
          setError(describeAsrError(err));
          setStatus("error");
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setStatus("recording");
      stopTimerRef.current = setTimeout(stop, MAX_RECORDING_SECONDS * 1000);
    },
    [stop, transcribe],
  );

  const start = useCallback(async () => {
    if (recorderRef.current || startingRef.current) return;
    startingRef.current = true;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone capture is not available in this browser.");
      setStatus("error");
      startingRef.current = false;
      return;
    }
    let stream: MediaStream | null = null;
    try {
      setStatus("loading");
      // Ask for the mic while the tap is still a user gesture; iOS will not
      // grant it later from an async continuation.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      // Unlock audio output/decoding on iOS inside the gesture.
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") await ctx.resume();
      // Download (with progress) if needed; recording starts right after.
      await ensureWorker();
      beginRecording(stream);
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      console.error(err);
      setError(describeAsrError(err));
      setStatus("error");
    } finally {
      startingRef.current = false;
    }
  }, [beginRecording, ensureWorker]);

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      recorderRef.current?.stop();
      workerRef.current?.terminate();
      audioCtxRef.current?.close();
    };
  }, []);

  const busy = status === "loading" || status === "transcribing";
  const recording = status === "recording";
  return {
    status,
    modelState,
    progress,
    error,
    busy,
    recording,
    start,
    stop,
  };
}
