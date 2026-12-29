type GlyphLane = {
  id: "distant" | "giant" | "specks";
  glyphs: readonly string[];
  tilts: readonly number[];
};

// A slow right-to-left river of IPA glyphs for the landing hero. The order is
// fixed so server and client markup match; rotations add a little hand-set
// irregularity without making the motion feel busy.
const LANES: readonly GlyphLane[] = [
  {
    id: "distant",
    glyphs: [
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
    ],
    tilts: [-4, 3, -2, 5, -3, 2, -5, 4],
  },
  {
    id: "giant",
    glyphs: ["ə", "ʃ", "ŋ", "θ", "ð", "ʒ", "ɹ", "ɑ"],
    tilts: [-8, 6, -4, 7, -5, 5, -7, 4],
  },
  {
    id: "specks",
    glyphs: [
      "/ˈdʒeɪs/",
      "/ˈwɔtɝ/",
      "/naɪt/",
      "/mɛzɔ̃/",
      "/ʃɪp/",
      "/bɹɛd/",
      "/ˈlɪtəl/",
      "/fɹɛnd/",
      "/ˈmʌðɚ/",
      "/θɪŋk/",
      "/ˈbjuːtəfəl/",
      "/ˈmɛʒɚ/",
    ],
    tilts: [-2, 1, -1, 2, -2, 1, -1, 2],
  },
];

export function HeroBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden"
    >
      <div className="hero-backdrop-field">
        {LANES.map((lane) => (
          <div
            key={lane.id}
            className={`hero-glyph-lane hero-glyph-lane--${lane.id}`}
          >
            <div className="hero-glyph-track">
              {[0, 1].map((copy) => (
                <div key={copy} className="hero-glyph-sequence">
                  {lane.glyphs.map((glyph, index) => (
                    <span
                      key={index}
                      className="hero-glyph"
                      data-glyph={glyph}
                      style={{
                        transform: `rotate(${
                          lane.tilts[index % lane.tilts.length]
                        }deg)`,
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
