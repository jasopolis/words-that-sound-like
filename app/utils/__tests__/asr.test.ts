import { describeAsrError, toMono16k } from "../asr";

describe("toMono16k", () => {
  it("passes 16 kHz mono through unchanged", () => {
    const x = new Float32Array([0.1, -0.2, 0.3]);
    const out = toMono16k([x], 16000);
    [0.1, -0.2, 0.3].forEach((v, i) => expect(out[i]).toBeCloseTo(v, 6));
  });

  it("mixes channels down to mono", () => {
    const left = new Float32Array([0.5, 0.5]);
    const right = new Float32Array([-0.5, 0.25]);
    const out = toMono16k([left, right], 16000);
    expect(Array.from(out)).toEqual([0, 0.375]);
  });

  it("resamples to 16 kHz with the right length", () => {
    const n = 4800; // 0.1 s at 48 kHz
    const x = new Float32Array(n).fill(0.25);
    const out = toMono16k([x], 48000);
    expect(out.length).toBe(1600);
    // a constant signal stays constant under linear interpolation
    expect(out[800]).toBeCloseTo(0.25, 6);
  });
});

describe("describeAsrError", () => {
  it("explains missing WebAssembly SIMD support", () => {
    expect(
      describeAsrError(new Error("CompileError: wasm validation error")),
    ).toMatch(/WebAssembly SIMD/);
  });

  it("explains microphone permission failures", () => {
    expect(
      describeAsrError(new Error("NotAllowedError: Permission denied")),
    ).toMatch(/Microphone permission/);
  });

  it("passes other messages through", () => {
    expect(describeAsrError(new Error("boom"))).toBe("boom");
  });
});
