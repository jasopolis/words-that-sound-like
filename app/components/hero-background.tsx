// A full-bleed grid of single IPA glyphs for the landing hero. The order is
// fixed so server and client markup match; 30 glyphs fill a 6 x 5 grid and the
// whole grid is duplicated for a seamless right-to-left drift.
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
  "æ",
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
  "ɸ",
] as const;

const TILTS = [-6, 4, -3, 5, -4, 3, 5, -5] as const;

export function HeroBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden"
    >
      <div className="hero-backdrop-field">
        <div className="hero-glyph-track">
          {[0, 1].map((copy) => (
            <div key={copy} className="hero-glyph-grid">
              {GRID_GLYPHS.map((glyph, index) => (
                <span
                  key={index}
                  className="hero-glyph"
                  data-glyph={glyph}
                  style={{
                    transform: `rotate(${TILTS[index % TILTS.length]}deg)`,
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
