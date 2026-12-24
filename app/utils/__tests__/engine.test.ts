import { decodeCtc } from "../../../public/runtime/engine.js";

// Frame helpers over a 2-char vocab: index 0 is blank, 1 = "a", 2 = "b".
const chars = ["a", "b"];
const frame = (...logits: number[]) => logits;

describe("decodeCtc", () => {
  it("decodes a simple sequence", () => {
    const frames = [frame(0, 1, 0), frame(0, 0, 1), frame(0, 2, 0)];
    expect(decodeCtc(new Float32Array(frames.flat()), chars)).toBe("aba");
  });

  it("collapses repeated frames but not across a blank", () => {
    // a a blank a b b -> "aab" (classic CTC collapse rule)
    const frames = [
      frame(0, 1, 0),
      frame(0, 5, 0),
      frame(1, 0, 0),
      frame(0, 1, 0),
      frame(0, 0, 7),
      frame(0, 0, 7),
    ];
    expect(decodeCtc(new Float32Array(frames.flat()), chars)).toBe("aab");
  });

  it("drops all-blank audio", () => {
    const frames = [frame(1, 0, 0), frame(2, 0, 0), frame(1, 0, 0)];
    expect(decodeCtc(new Float32Array(frames.flat()), chars)).toBe("");
    expect(decodeCtc(new Float32Array([]), chars)).toBe("");
  });

  it("picks the highest-scoring symbol per frame", () => {
    const frames = [frame(0.1, 0.9, 0.8), frame(0.9, 0.2, 0.1)];
    expect(decodeCtc(new Float32Array(frames.flat()), chars)).toBe("a");
  });
});
