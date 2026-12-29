"use client";

import { useEffect, useState, type CSSProperties } from "react";

// A viewport-filling grid of single IPA glyphs for the landing hero. The grid
// dimensions follow the window aspect ratio so the glyphs stay as large as
// possible without touching, while keeping around 16 glyphs on screen. Each
// grid is duplicated for a seamless right-to-left drift.
const GRID_GLYPHS = [
  "ə",
  "ʃ",
  "ŋ",
  "θ",
  "ð",
  "ʒ",
  "ɹ",
  "ɑ",
  "ɪ",
  "ʊ",
  "ɛ",
  "ɘ",
  "ʌ",
  "ɒ",
  "ɜ",
  "ɐ",
  "ɾ",
  "ɫ",
  "ɲ",
  "ʎ",
  "ʁ",
  "χ",
  "ç",
  "ʝ",
  "ɣ",
  "ħ",
  "ʕ",
  "ʔ",
  "ɦ",
  "ɵ",
] as const;

// Conservative share of a grid cell a glyph may occupy so mixed fallback fonts
// never bleed into a neighboring cell.
export const GLYPH_WIDTH_EM = 0.68;
export const GLYPH_HEIGHT_EM = 1.05;
const GLYPH_ASPECT = GLYPH_WIDTH_EM / GLYPH_HEIGHT_EM;
const TARGET_GLYPH_COUNT = 16;

export type GridDimensions = {
  cols: number;
  rows: number;
};

const DEFAULT_GRID: GridDimensions = { cols: 4, rows: 4 };

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

export function getGridDimensions(aspectRatio: number): GridDimensions {
  const aspect =
    Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const cols = clamp(
    Math.round(
      Math.sqrt((TARGET_GLYPH_COUNT * aspect) / GLYPH_ASPECT),
    ),
    2,
    9,
  );
  const rows = clamp(Math.round(TARGET_GLYPH_COUNT / cols), 2, 8);
  return { cols, rows };
}

export function HeroBackground() {
  const [grid, setGrid] = useState<GridDimensions>(DEFAULT_GRID);

  useEffect(() => {
    const update = () => {
      const next = getGridDimensions(window.innerWidth / window.innerHeight);
      setGrid((prev) =>
        prev.cols === next.cols && prev.rows === next.rows ? prev : next,
      );
    };

    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const glyphCount = grid.cols * grid.rows;
  const backdropStyle = {
    "--cols": grid.cols,
    "--rows": grid.rows,
    "--glyph-width": GLYPH_WIDTH_EM,
    "--glyph-height": GLYPH_HEIGHT_EM,
  } as CSSProperties;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden"
    >
      <div className="hero-backdrop-field" style={backdropStyle}>
        <div className="hero-glyph-track">
          {[0, 1].map((copy) => (
            <div key={copy} className="hero-glyph-grid">
              {Array.from({ length: glyphCount }, (_, index) => (
                <span
                  key={index}
                  className="hero-glyph"
                  data-glyph={GRID_GLYPHS[index % GRID_GLYPHS.length]}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
