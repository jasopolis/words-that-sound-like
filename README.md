# Words That Sound Like

A simple lookup tool for words that sound (phonetically) like a given word.

## Record instead of typing

For English you can also say a word instead of typing it. The mic button
starts as **Enable local dictation**: the first click downloads the speech
model (with a progress bar) — nothing is fetched until you ask for it. Once
ready, the mic button turns solid: each click then records a snippet that a
small speech model transcribes **entirely in your browser** (onnxruntime-web,
WASM) straight to IPA, which feeds the usual similarity search. No audio
ever leaves the page.

The model is a fine-tune of the MIT-licensed
[Moonshine Streaming Tiny](https://huggingface.co/moonshine-ai/moonshine-streaming-tiny)
that emits IPA directly, exported to two ONNX graphs (encoder + merged
decoder) plus a character-level tokenizer. The weights are not committed;
fetch them into `public/models/`:

```bash
node scripts/fetch-asr-model.mjs --base <url-or-local-path>
```

`--base` points at the ONNX export directory of the fine-tune (local path or
`https://` URL; add `--fp32` for the full-precision graphs). Alternatively,
set `NEXT_PUBLIC_ASR_MODEL_BASE` to a hosted copy and redeploy. Without the
files the button explains exactly what is missing — the rest of the app
works unchanged.

Notes:

- The model is English-only and outputs en-us flavored IPA, so the Record
  button is offered for the English (UK/US) dictionaries. The similarity
  scoring tolerates accent differences (related sounds get small
  penalties), so UK results are still useful.
- Recordings are capped at 12 s; a single word works best.

## Similarity scores

Scoring is relatively simple, based on IPA string distance but taking into account similar syllables:

- Sounds in the same category (like /i/ and /ɪ/) get a small penalty (0.3)
- Related sounds (like /p/ and /b/, or /s/ and /z/) get a medium penalty (0.6)
- Completely different sounds get full penalty (1.0)

Categories are set by:

- Vowels grouped by height/backness (high front, mid back, etc.)
- Consonants by manner (stops, fricatives, nasals, liquids)
- Voicing pairs (p/b, t/d, k/g, f/v, s/z, etc.)

Note: I am not a linguist and this definitely works less well for non-Western languages (extended IPA support would be a logical next step). Definitely accepting any suggestions!

## Getting Started

```bash
npm install
```

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

```bash
npm run build
```

## Data Source

Pronunciation data and wordlists from [open-dict-data/ipa-dict](https://github.com/open-dict-data/ipa-dict).
