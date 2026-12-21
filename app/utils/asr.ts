import { useCallback, useEffect, useRef, useState } from "react";

export type AsrStatus =
  | "idle"
  | "loading"
  | "recording"
  | "transcribing"
  | "error";

type WorkerReply =
  | { type: "ready" }
  | { type: "result"; id: number; ipa: string }
  | { type: "error"; message: string };

export const MAX_RECORDING_SECONDS = 3;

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

/**
 * Records one spoken word and transcribes it to IPA with the local CTC model
 * (wasm engine in a worker, weights cached after the first use).
 */
export function useSpeechToIpa(onResult: (ipa: string) => void) {
  const [status, setStatus] = useState<AsrStatus>("idle");
  const [error, setError] = useState("");
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef<Promise<void> | null>(null);
  const pendingRef = useRef<{
    resolve: (ipa: string) => void;
    reject: (err: Error) => void;
  } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const ensureWorker = useCallback(() => {
    if (!workerRef.current) {
      const worker = new Worker("/runtime/asr-worker.js", { type: "module" });
      worker.onmessage = (e: MessageEvent<WorkerReply>) => {
        const msg = e.data;
        if (msg.type === "result") {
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
      readyRef.current = new Promise<void>((resolve, reject) => {
        const onMessage = (e: MessageEvent<WorkerReply>) => {
          if (e.data.type === "ready") {
            worker.removeEventListener("message", onMessage);
            resolve();
          } else if (e.data.type === "error") {
            worker.removeEventListener("message", onMessage);
            readyRef.current = null;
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

  const start = useCallback(async () => {
    if (recorderRef.current) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone capture is not available in this browser.");
      setStatus("error");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      setError("Microphone permission was denied.");
      setStatus("error");
      return;
    }

    // Load the model in the background while the user speaks.
    const ready = ensureWorker().catch(() => {});

    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      recorderRef.current = null;
      try {
        setStatus("transcribing");
        await ready;
        const blob = new Blob(chunks, { type: recorder.mimeType });
        const ctx = new AudioContext();
        if (ctx.state === "suspended") await ctx.resume();
        const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
        await ctx.close();
        const channels = Array.from(
          { length: decoded.numberOfChannels },
          (_, i) => decoded.getChannelData(i),
        );
        const ipa = await transcribe(toMono16k(channels, decoded.sampleRate));
        onResultRef.current(ipa);
        setStatus("idle");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not transcribe audio.",
        );
        setStatus("error");
      }
    };

    recorderRef.current = recorder;
    recorder.start();
    setStatus("recording");
    stopTimerRef.current = setTimeout(stop, MAX_RECORDING_SECONDS * 1000);
  }, [ensureWorker, stop, transcribe]);

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      recorderRef.current?.stop();
      workerRef.current?.terminate();
    };
  }, []);

  const busy = status === "loading" || status === "transcribing";
  const recording = status === "recording";
  return { status, error, busy, recording, start, stop };
}
