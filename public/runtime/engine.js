// Minimal browser runtime for the wtsl IPA CTC engine.
//
//   const engine = await createEngine({
//     wasmUrl: "/runtime/wtsl_engine.wasm",
//     weightsUrl: "/runtime/ctc_ipa_q8.bin",
//     vocabUrl: "/runtime/ctc_vocab.json",
//   });
//   const ipa = engine.transcribe(float32Samples16k);
//
// Everything runs locally: no audio or text leaves the page. The wasm and
// weights are fetched once and cached via the Cache API.

async function fetchCached(url, cacheName) {
  if (!("caches" in globalThis)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
    return res.arrayBuffer();
  }
  const cache = await caches.open(cacheName);
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
  await cache.put(url, res.clone());
  return res.arrayBuffer();
}

// Greedy CTC: per-frame argmax, collapse repeats, drop blank (index 0).
export function decodeCtc(logits, chars) {
  const V = chars.length + 1;
  let out = "";
  let prev = -1;
  for (let f = 0; f < logits.length / V; f++) {
    let best = 0;
    for (let v = 1; v < V; v++) {
      if (logits[f * V + v] > logits[f * V + best]) best = v;
    }
    if (best !== prev && best !== 0) out += chars[best - 1];
    prev = best;
  }
  return out;
}

export async function createEngine({ wasmUrl, weightsUrl, vocabUrl }) {
  const [wasmBytes, weightsBytes, vocabRes] = await Promise.all([
    fetchCached(wasmUrl, "wtsl-runtime-v1"),
    fetchCached(weightsUrl, "wtsl-runtime-v1"),
    fetch(vocabUrl),
  ]);
  if (!vocabRes.ok) throw new Error(`fetch ${vocabUrl}: ${vocabRes.status}`);
  const { chars } = JSON.parse(await vocabRes.text());

  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const ex = instance.exports;
  const wptr = ex.alloc(weightsBytes.byteLength);
  new Uint8Array(ex.memory.buffer).set(new Uint8Array(weightsBytes), wptr);
  if (ex.init(wptr, weightsBytes.byteLength) !== 0) {
    throw new Error("engine init failed");
  }

  const V = ex.vocab_size();
  return {
    // audio: mono 16 kHz f32 samples, at most a few seconds.
    transcribe(audio) {
      if (audio.length === 0) return "";
      const ptr = ex.alloc(audio.length * 4);
      new Float32Array(ex.memory.buffer, ptr, audio.length).set(audio);
      const frames = ex.run_audio(ptr, audio.length);
      const logits = new Float32Array(
        ex.memory.buffer,
        ex.logits_ptr(),
        frames * V,
      );
      return decodeCtc(logits, chars);
    },
  };
}
