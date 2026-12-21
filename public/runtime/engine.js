// Minimal browser runtime for the wtsl IPA CTC engine.
//
//   const engine = await createEngine({
//     wasmUrl: "/runtime/wtsl_engine.wasm",
//     weightsUrl: "/runtime/ctc_ipa_q8.bin",
//     vocabUrl: "/runtime/ctc_vocab.json",
//   });
//   const ipa = engine.transcribe(float32Samples16k);
//
// Everything runs locally: no audio or text leaves the page.

export async function fetchCached(url, cacheName = "wtsl-runtime-v1") {
  if (!("caches" in globalThis)) return (await fetch(url)).arrayBuffer();
  const cache = await caches.open(cacheName);
  let res = await cache.match(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
    await cache.put(url, res.clone());
  }
  return res.arrayBuffer();
}

export async function createEngine({ wasmUrl, weightsUrl, vocabUrl, cache = true }) {
  const load = cache ? fetchCached : (u) => fetch(u).then((r) => r.arrayBuffer());
  const [wasmBytes, weightsBytes, vocabText] = await Promise.all([
    load(wasmUrl),
    load(weightsUrl),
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

  return { transcribe, maxSeconds: 3 };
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
