// Minimal browser runtime for the wtsl IPA CTC engine.
//
//   const engine = await createEngine({
//     wasmUrl: "/runtime/wtsl_engine.wasm",
//     weightsUrl: "/runtime/ctc_ipa_q8.bin",
//     vocabUrl: "/runtime/ctc_vocab.json",
//     onProgress: ({ loadedBytes, totalBytes }) => { ... },
//   });
//   const ipa = engine.transcribe(float32Samples16k);
//
// Everything runs locally: no audio or text leaves the page.

async function readWithProgress(res, report) {
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body) {
    const buf = await res.arrayBuffer();
    report(buf.byteLength, total || buf.byteLength);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    report(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out.buffer;
}

export async function fetchCached(url, cacheName = "wtsl-runtime-v1", onProgress) {
  const report = (loadedBytes, totalBytes) => onProgress?.({ loadedBytes, totalBytes });
  if (!("caches" in globalThis)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
    return readWithProgress(res, report);
  }
  const cache = await caches.open(cacheName);
  const hit = await cache.match(url);
  if (hit) {
    const buf = await hit.arrayBuffer();
    report(buf.byteLength, buf.byteLength);
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
  await cache.put(url, res.clone());
  return readWithProgress(res, report);
}

export async function createEngine({ wasmUrl, weightsUrl, vocabUrl, cache = true, onProgress }) {
  const load = (u, cb) =>
    cache
      ? fetchCached(u, "wtsl-runtime-v1", cb)
      : fetch(u)
          .then((r) => {
            if (!r.ok) throw new Error(`fetch ${u}: ${r.status}`);
            return readWithProgress(r, cb ?? (() => {}));
          });
  const [wasmBytes, weightsBytes, vocabText] = await Promise.all([
    load(wasmUrl),
    load(weightsUrl, onProgress),
    fetch(vocabUrl).then((r) => r.text()),
  ]);
  const vocab = JSON.parse(vocabText);

  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const ex = instance.exports;
  const mem = () => new Uint8Array(ex.memory.buffer);

  const wptr = ex.alloc(weightsBytes.byteLength);
  mem().set(new Uint8Array(weightsBytes), wptr);
  if (ex.init(wptr, weightsBytes.byteLength) !== 0) throw new Error("engine init failed");

  const V = ex.vocab_size();
  const chars = vocab.chars;

  // Greedy CTC: per-frame argmax, collapse repeats, drop blank.
  function decode(frames) {
    const logits = new Float32Array(ex.memory.buffer, ex.logits_ptr(), frames * V);
    let out = "";
    let prev = -1;
    for (let f = 0; f < frames; f++) {
      let best = 0;
      for (let v = 1; v < V; v++) if (logits[f * V + v] > logits[f * V + best]) best = v;
      if (best !== prev && best !== 0) out += chars[best - 1];
      prev = best;
    }
    return out;
  }

  function transcribe(audio) {
    if (audio.length === 0) return "";
    const ptr = ex.alloc(audio.length * 4);
    new Float32Array(ex.memory.buffer, ptr, audio.length).set(audio);
    return decode(ex.run_audio(ptr, audio.length));
  }

  return {
    transcribe,
    maxSeconds: 3,
    get memoryBytes() {
      return ex.memory.buffer.byteLength;
    },
  };
}

// Mic/CV audio at an arbitrary rate -> mono 16 kHz f32.
export function toMono16k(channelData, sampleRate) {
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
