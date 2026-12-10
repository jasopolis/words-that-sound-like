#!/usr/bin/env node
// Fetch the on-device speech→IPA model graphs (ONNX export of the Moonshine
// Streaming Tiny → English IPA fine-tune) into public/models/, where the
// Record button loads them from. Works with both local export directories
// and https:// URLs (e.g. a Hugging Face resolve/main folder).
//
// Usage:
//   node scripts/fetch-asr-model.mjs --base <url-or-local-path> [--fp32]
//
// Environment variable alternative for the base:
//   ASR_MODEL_BASE=<url-or-local-path> node scripts/fetch-asr-model.mjs

import { createWriteStream } from "node:fs";
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const INT8_FILES = [
  "encoder_model_quantized.onnx",
  "decoder_model_merged_quantized.onnx",
  "tokenizer.json",
];

const FP32_FILES = [
  "encoder_model.onnx",
  "decoder_model_merged.onnx",
];

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};

const base = flag("--base") || process.env.ASR_MODEL_BASE;
const fp32 = args.includes("--fp32");

if (!base) {
  console.error(
    "Missing --base <url-or-local-path> (or ASR_MODEL_BASE). " +
      "Point it at the ONNX export of the IPA fine-tune.",
  );
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "..", "public", "models");
await mkdir(outDir, { recursive: true });

const files = fp32 ? [...INT8_FILES, ...FP32_FILES] : INT8_FILES;

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText} for ${url}`);
  }
  const total = Number(res.headers.get("content-length")) || 0;
  const write = createWriteStream(dest);
  let read = 0;
  for await (const chunk of res.body) {
    read += chunk.length;
    write.write(chunk);
    if (total) {
      process.stdout.write(
        `\r${path.basename(dest)} ${((read / total) * 100).toFixed(1)}%   `,
      );
    }
  }
  await new Promise((resolve, reject) => {
    write.end(resolve);
    write.on("error", reject);
  });
  process.stdout.write(`\r${path.basename(dest)} — ${(read / 1e6).toFixed(1)} MB      \n`);
}

async function localCopy(src, dest) {
  const info = await stat(src);
  if (!info.isFile()) throw new Error(`Not a file: ${src}`);
  await copyFile(src, dest);
  console.log(`${path.basename(dest)} — copied (${(info.size / 1e6).toFixed(1)} MB)`);
}

for (const file of files) {
  const dest = path.join(outDir, file);
  if (/^https?:\/\//.test(base)) {
    const url = `${base.replace(/\/?$/, "/")}${file}`;
    await download(url, dest);
  } else {
    await localCopy(path.resolve(base, file), dest);
  }
}

console.log(`\nDone. Model files are in ${outDir}`);
console.log(
  "The Record button will now transcribe speech on-device in the browser.",
);
