# Speech model files

This directory holds the on-device speech→IPA model used by the "Record"
button. The files are large binary artifacts and are **not committed** —
fetch them with:

```bash
node scripts/fetch-asr-model.mjs --base <url-or-local-path>
```

`--base` must point at an ONNX export of the Moonshine Streaming Tiny →
English IPA fine-tune (`training/export_onnx.py` output), either a local
directory or an `https://` URL (for example a Hugging Face `resolve/main`
folder). The int8 graphs are fetched by default (~86 MB total):

| File | Purpose |
|---|---|
| `encoder_model_quantized.onnx` | raw 16 kHz audio → decoder-ready states |
| `decoder_model_merged_quantized.onnx` | prefill + greedy decode steps (merged KV cache) |
| `tokenizer.json` | character-level IPA vocabulary |

Add `--fp32` to also fetch the full-precision graphs (~176 MB). The app
loads the int8 graphs from this directory (or from
`NEXT_PUBLIC_ASR_MODEL_BASE` when that variable is set), entirely in the
browser via onnxruntime-web — no audio leaves the page.
