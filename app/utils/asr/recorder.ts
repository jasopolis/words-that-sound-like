// Mic snippet recording: getUserMedia → MediaRecorder → AudioBuffer, then
// resampled to the mono 16 kHz float32 the model frontend expects. Mirrors
// the capture path of the model repo's browser demo (web/app.js).

import { toMono16k, type AudioBufferLike } from "./engine";

export type MicRecording = {
  /** Stop recording and resolve with mono 16 kHz samples. */
  stop: () => Promise<Float32Array>;
  /** Stop recording and discard the audio. */
  cancel: () => void;
};
export class MicUnavailableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "MicUnavailableError";
  }
}

/**
 * Start a mic recording. `onAutoStop` fires once when the max-duration
 * timer ends the capture, so callers can treat the cap exactly like the
 * user clicking stop (it never fires when they stop or cancel first).
 */
export async function startMicRecording(
  maxSeconds = 10,
  onAutoStop?: () => void,
): Promise<MicRecording> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    throw new MicUnavailableError("Audio recording is not supported in this browser.");
  }
  if (typeof MediaRecorder === "undefined") {
    throw new MicUnavailableError("MediaRecorder is not supported in this browser.");
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    // NotAllowedError (denied), NotFoundError (no device) keep their name so
    // the UI can show the right hint.
    throw err;
  }

  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e: BlobEvent) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  const done = new Promise<Float32Array>((resolve, reject) => {
    recorder.onstop = async () => {
      if (timer) clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      try {
        const blob = new Blob(chunks, { type: recorder.mimeType });
        const ctx = new AudioContext();
        try {
          const buffer = (await ctx.decodeAudioData(
            await blob.arrayBuffer(),
          )) as unknown as AudioBufferLike;
          resolve(toMono16k(buffer));
        } finally {
          void ctx.close().catch(() => {});
        }
      } catch (err) {
        reject(
          new MicUnavailableError("The recording could not be decoded.", err),
        );
      }
    };
    recorder.onerror = () => {
      if (timer) clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      reject(new MicUnavailableError("Recording failed."));
    };
  });

  recorder.start();
  timer = setTimeout(() => {
    if (recorder.state === "inactive") return;
    recorder.stop();
    onAutoStop?.();
  }, maxSeconds * 1000);

  return {
    stop: async () => {
      if (recorder.state !== "inactive") recorder.stop();
      return done;
    },
    cancel: () => {
      if (timer) clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      if (recorder.state !== "inactive") recorder.stop();
    },
  };
}
