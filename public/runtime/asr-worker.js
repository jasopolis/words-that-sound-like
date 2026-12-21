// Local IPA speech recognizer worker: wasm CTC engine, no network beyond
// the one-time wasm/weights fetch (cached by the Cache API).
import { createEngine } from "./engine.js";

let enginePromise = null;

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === "init") {
    enginePromise ??= createEngine({
      wasmUrl: "/runtime/wtsl_engine.wasm",
      weightsUrl: "/runtime/ctc_ipa_q8.bin",
      vocabUrl: "/runtime/ctc_vocab.json",
      onProgress: (p) =>
        self.postMessage({
          type: "progress",
          loadedBytes: p.loadedBytes,
          totalBytes: p.totalBytes,
        }),
    });
    try {
      await enginePromise;
      self.postMessage({ type: "ready" });
    } catch (err) {
      enginePromise = null;
      self.postMessage({ type: "error", message: String(err?.message ?? err) });
    }
  } else if (msg.type === "transcribe") {
    try {
      const engine = await enginePromise;
      const ipa = engine.transcribe(new Float32Array(msg.audio));
      self.postMessage({ type: "result", id: msg.id, ipa });
    } catch (err) {
      self.postMessage({ type: "error", message: String(err?.message ?? err) });
    }
  }
};
