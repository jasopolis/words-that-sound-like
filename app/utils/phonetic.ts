// Phonetic similarity for IPA transcriptions.
//
// Two stages (background and measurements: docs/issue-3-similarity-ranking.md):
//
//  1. tokenize(): IPA string -> phones. Handles stress, tone, length and
//     diacritics across ipa-dict languages: tone letters (Chinese, Vietnamese),
//     ASCII ":" as length (Cantonese, Isan), tie bars, combining diacritics,
//     interior spaces and hyphens.
//
//  2. similarity(): feature-weighted edit distance in the spirit of ALINE
//     (Kondrak 2002): substitution costs come from articulatory features
//     (place, manner, voicing, vowel height/backness, ...), with soft rules
//     for schwa reduction, stress, tone and length.

import type { DictionaryEntry } from "./dictionary";

export type Phone = {
  seg: string; // base segment, e.g. "p", "aʊ" (digraphs are one segment)
  stress: 0 | 1 | 2; // 0 none, 1 primary, 2 secondary
  tone: string; // Chao digits, e.g. "51"; "" if unmarked
  long: boolean; // ː / ˑ / ":"
  sec: number; // bitmask of secondary features from diacritics
};

// ---------------------------------------------------------------------------
// Segment features
//
// Substitution costs are weighted feature differences in the spirit of ALINE
// (Kondrak 2002): the consonant weights below (place 40, manner 50, voicing 5,
// nasality 20, laterality 10, per 90) and the vowel weights (height 3,
// backness 2, rounding 2, per 10) are ALINE's salience weights, which the
// NLTK port tunes to replicate Kondrak's published results. The extra vowel
// dimensions (tenseness 1, rhoticity 2, offglide target 1+1) follow Karhila
// et al. 2019, whose articulatory feature set includes tense/lax-style vowel
// distinctions, rhoticity and diphthong direction.
//
// Vowels: [height, backness, rounded, tense, rhotic, glideHeight, glideBackness]
// (0-1 scales; the glide fields describe a diphthong's offglide and default to
// the vowel's own height/backness).
const VOWELS: Record<string, number[]> = {
  i: [1, 0, 0, 1], y: [1, 0, 1, 1],
  ɪ: [0.9, 0.1, 0], ʏ: [0.9, 0.1, 1],
  ɨ: [1, 0.5, 0], ʉ: [1, 0.5, 1],
  ɯ: [1, 1, 0], u: [1, 1, 1, 1], ʊ: [0.9, 0.9, 1],
  e: [0.65, 0, 0, 1], ø: [0.65, 0, 1, 1],
  ɘ: [0.65, 0.5, 0], ɵ: [0.65, 0.5, 1],
  ɤ: [0.65, 1, 0], o: [0.5, 0.9, 1, 1],
  ɛ: [0.4, 0.1, 0], œ: [0.4, 0.1, 1],
  ɜ: [0.5, 0.5, 0, 1], ɞ: [0.4, 0.5, 1],
  ʌ: [0.35, 0.6, 0], ɔ: [0.4, 0.9, 1],
  æ: [0.1, 0.1, 0], a: [0, 0.2, 0], ɶ: [0, 0.1, 1],
  ɐ: [0.2, 0.5, 0], ɑ: [0.05, 0.9, 0], ɒ: [0.05, 1, 1],
  ə: [0.5, 0.5, 0], ɚ: [0.5, 0.5, 0, 0, 1], ɝ: [0.5, 0.5, 0, 1, 1],
  eɪ: [0.65, 0, 0, 1, 0, 1, 0], ɛɪ: [0.4, 0.1, 0, 0, 0, 1, 0],
  oʊ: [0.5, 0.9, 1, 1, 0, 0.9, 0.9],
  aɪ: [0, 0.2, 0, 0, 0, 1, 0], aʊ: [0, 0.2, 0, 0, 0, 0.9, 0.9],
  ɔɪ: [0.4, 0.9, 1, 0, 0, 1, 0],
};

// Consonants: [place, manner, voiced, nasal, lateral]
// place: bilabial 1, labiodental .95, dental .9, alveolar .85, retroflex .8,
//        post-alveolar .75, palatal .7, velar .6, uvular .5, pharyngeal .3,
//        glottal .1
// manner: stop 1, affricate .9, fricative .85, trill .7, tap .65, approximant .6
const CONSONANTS: Record<string, number[]> = {
  p: [1, 1, 0], b: [1, 1, 1], ɓ: [1, 1, 1],
  t: [0.85, 1, 0], d: [0.85, 1, 1], ɗ: [0.85, 1, 1],
  ʈ: [0.8, 1, 0], ɖ: [0.8, 1, 1],
  k: [0.6, 1, 0], ɡ: [0.6, 1, 1], g: [0.6, 1, 1], ɠ: [0.6, 1, 1],
  q: [0.5, 1, 0], ɢ: [0.5, 1, 1], ʛ: [0.5, 1, 1], ʔ: [0.1, 1, 0],
  c: [0.7, 1, 0], ɟ: [0.7, 1, 1], ʄ: [0.7, 1, 1],
  f: [0.95, 0.85, 0], v: [0.95, 0.85, 1], ɸ: [1, 0.85, 0], β: [1, 0.85, 1],
  θ: [0.9, 0.85, 0], ð: [0.9, 0.85, 1],
  s: [0.85, 0.85, 0], z: [0.85, 0.85, 1],
  ʃ: [0.75, 0.85, 0], ʒ: [0.75, 0.85, 1],
  ʂ: [0.8, 0.85, 0], ʐ: [0.8, 0.85, 1],
  ɕ: [0.75, 0.85, 0], ʑ: [0.75, 0.85, 1], ɧ: [0.65, 0.85, 0],
  ç: [0.7, 0.85, 0], ʝ: [0.7, 0.85, 1],
  x: [0.6, 0.85, 0], ɣ: [0.6, 0.85, 1],
  χ: [0.5, 0.85, 0], ʁ: [0.5, 0.85, 1],
  ħ: [0.3, 0.85, 0], ʕ: [0.3, 0.85, 1], h: [0.1, 0.85, 0], ɦ: [0.1, 0.85, 1],
  ɬ: [0.85, 0.85, 0, 0, 1], ɮ: [0.85, 0.85, 1, 0, 1],
  m: [1, 1, 1, 1], ɱ: [0.95, 1, 1, 1], n: [0.85, 1, 1, 1],
  ɲ: [0.7, 1, 1, 1], ŋ: [0.6, 1, 1, 1], ɳ: [0.8, 1, 1, 1], ɴ: [0.5, 1, 1, 1],
  l: [0.85, 0.6, 1, 0, 1], ɫ: [0.85, 0.6, 1, 0, 1], ɭ: [0.8, 0.6, 1, 0, 1],
  ʎ: [0.7, 0.6, 1, 0, 1],
  ɹ: [0.85, 0.6, 1], ɻ: [0.8, 0.6, 1],
  ɾ: [0.85, 0.65, 1], ɺ: [0.85, 0.65, 1, 0, 1],
  ɽ: [0.8, 0.65, 1], r: [0.85, 0.7, 1], ʀ: [0.5, 0.7, 1],
  ʙ: [1, 0.7, 1], ʋ: [0.95, 0.6, 1],
  w: [1, 0.6, 1], ʍ: [1, 0.6, 0], ɥ: [1, 0.6, 1],
  j: [0.7, 0.6, 1], ɰ: [0.6, 0.6, 1],
  tʃ: [0.75, 0.9, 0], dʒ: [0.75, 0.9, 1],
  ts: [0.85, 0.9, 0], dz: [0.85, 0.9, 1],
  tɕ: [0.75, 0.9, 0], dʑ: [0.75, 0.9, 1],
  tʂ: [0.8, 0.9, 0], ɖʐ: [0.8, 0.9, 1],
};

const isVowel = (seg: string) => seg in VOWELS;

// Memoized base-cost lookup, two-level to avoid allocating a combined key
// string for every edit-distance cell (the scoring loop is O(dictionary ×
// phones²); key allocation dominates otherwise).
const costCache = new Map<string, Map<string, number>>();

function baseCost(a: string, b: string): number {
  if (a === b) return 0;
  let row = costCache.get(a);
  if (row === undefined) {
    row = new Map();
    costCache.set(a, row);
  }
  const cached = row.get(b);
  if (cached !== undefined) return cached;

  const va = VOWELS[a], vb = VOWELS[b], ca = CONSONANTS[a], cb = CONSONANTS[b];
  let cost: number;
  if (va && vb) {
    const gh1 = va[5] ?? va[0], gb1 = va[6] ?? va[1];
    const gh2 = vb[5] ?? vb[0], gb2 = vb[6] ?? vb[1];
    cost =
      (3 * Math.abs(va[0] - vb[0]) +
        2 * Math.abs(va[1] - vb[1]) +
        2 * Math.abs(va[2] - vb[2]) +
        Math.abs((va[3] ?? 0) - (vb[3] ?? 0)) +
        2 * Math.abs((va[4] ?? 0) - (vb[4] ?? 0)) +
        Math.abs(gh1 - gh2) +
        Math.abs(gb1 - gb2)) /
      10;
  } else if (ca && cb) {
    cost =
      (40 * Math.abs(ca[0] - cb[0]) +
        50 * Math.abs(ca[1] - cb[1]) +
        5 * Math.abs(ca[2] - cb[2]) +
        20 * Math.abs((ca[3] ?? 0) - (cb[3] ?? 0)) +
        10 * Math.abs((ca[4] ?? 0) - (cb[4] ?? 0))) /
      90;
  } else if ((va || ca) && (vb || cb)) {
    cost = 0.9; // vowel vs consonant
  } else {
    cost = 1; // unknown segment(s)
  }
  cost = Math.min(cost, 1);
  row.set(b, cost);
  return cost;
}

// ---------------------------------------------------------------------------
// Tokenizer

const DIGRAPHS = new Set([
  "aɪ", "aʊ", "ɔɪ", "eɪ", "oʊ", "ɛɪ",
  "tʃ", "dʒ", "ts", "dz", "tɕ", "dʑ", "tʂ", "ɖʐ",
]);

const SKIP = new Set([
  "/", "[", "]", ".", " ", "\t", "-", "|", "‖", "‿", "⁀",
  "↗", "↘", "¹", "²", "ǀ",
  "(", ")", "{", "}", "⟨", "⟩",
  '"', "“", "”", "„",
  "‐", "‑", "‒", "–", "—", "―", "−",
  "／", "［", "］", "（", "）",
  "\u00AD", "\u200B", "\u200C", "\u200D", "\u2060", "\uFEFF",
]);

const PRIMARY_STRESS = new Set(["ˈ", "'", "’", "‘", "´", "′", "ʹ", "＇"]);

// Common lookalikes, legacy IPA letters, affricate ligatures, and ASCII
// fallbacks users paste in place of the canonical ipa-dict spellings.
const CHAR_ALIASES: Record<string, string> = {
  "ǝ": "ə",
  "α": "ɑ", "ε": "ɛ", "ϵ": "ɛ", "γ": "ɣ", "φ": "ɸ", "ϕ": "ɸ",
  "ɩ": "ɪ", "ɷ": "ʊ",
  "ʦ": "ts", "ʣ": "dz", "ʧ": "tʃ", "ʤ": "dʒ", "ʨ": "tɕ", "ʥ": "dʑ",
  "ᵐ": "m", "ⁿ": "n", "ᵑ": "ŋ", "ᵊ": "ə",
  "꞉": "ː", "∶": "ː", "：": "ː", "˸": "ː",
  "?": "ʔ",
};
const CHAR_ALIAS_PATTERN = new RegExp(
  `[${Object.keys(CHAR_ALIASES).join("")}]`,
  "g",
);

// Secondary (diacritic) features, as bits on a phone.
const SEC = {
  aspirated: 1 << 0,
  ejective: 1 << 1,
  palatalized: 1 << 2,
  labialized: 1 << 3,
  velarized: 1 << 4,
  pharyngealized: 1 << 5,
  nasalized: 1 << 6,
  syllabic: 1 << 7,
  nonsyllabic: 1 << 8,
  lowered: 1 << 9,
  raised: 1 << 10,
  retracted: 1 << 11,
  unreleased: 1 << 12,
  tense: 1 << 13,
  centralized: 1 << 14,
  voiceless: 1 << 15,
  voiced: 1 << 16,
  short: 1 << 17,
  dental: 1 << 18,
  apical: 1 << 19,
  rhotic: 1 << 20,
} as const;

// Modifier letters and combining marks attach to the preceding phone
// (pʰ, dˤ, aʊ̯, n̩, ɔ̃, ...).
const DIACRITICS: Record<string, number> = {
  "ʰ": SEC.aspirated, "ʼ": SEC.ejective, "ʷ": SEC.labialized,
  "ᵝ": SEC.labialized, "ʲ": SEC.palatalized, "ˠ": SEC.velarized,
  "ˤ": SEC.pharyngealized, "ʱ": SEC.aspirated,
  "̃": SEC.nasalized, "̩": SEC.syllabic, "̯": SEC.nonsyllabic,
  "̍": SEC.syllabic, "̞": SEC.lowered, "̝": SEC.raised,
  "̠": SEC.retracted, "̚": SEC.unreleased, "͈": SEC.tense,
  "̈": SEC.centralized, "̥": SEC.voiceless, "̊": SEC.voiceless,
  "̬": SEC.voiced, "̆": SEC.short, "̧": SEC.palatalized,
  "̪": SEC.dental, "̺": SEC.apical, "̹": SEC.labialized,
  "˞": SEC.rhotic, "ʳ": SEC.rhotic,
};

// Tone letters and tone diacritics collect into the preceding phone's tone.
const TONE_MARKS: Record<string, string> = {
  "˥": "5", "˦": "4", "˧": "3", "˨": "2", "˩": "1", "ˀ": "ˀ",
  "̋": "5", "́": "4", "̄": "3", "̀": "2", "̏": "1",
  "̌": "24", "̂": "42", "̑": "242",
};

const bitCount = (n: number) => {
  let c = 0;
  for (; n; n &= n - 1) c++;
  return c;
};

export function tokenize(ipa: string): Phone[] {
  const phones: Phone[] = [];
  let pendingStress: 0 | 1 | 2 = 0; // attaches to the next vowel (the nucleus)
  // NFD exposes precomposed diacritics as combining marks; ç is an IPA base
  // letter, so re-compose it after decomposition. Tie bars (t͡ʃ) only join
  // two base characters into one segment; dropping them lets the digraph
  // munch below see "tʃ" directly.
  const chars = [
    ...ipa
      .normalize("NFD")
      .toLowerCase()
      .replaceAll("c\u0327", "ç")
      .replace(CHAR_ALIAS_PATTERN, (c) => CHAR_ALIASES[c]),
  ].filter((c) => c !== "͡" && c !== "͜");
  const last = () => phones[phones.length - 1];

  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (SKIP.has(c) || /\s/.test(c)) continue;
    if (PRIMARY_STRESS.has(c)) {
      pendingStress = 1;
      continue;
    }
    if (c === "ˌ" || c === ",") {
      pendingStress = 2;
      continue;
    }
    if (c === "ː" || c === "ˑ" || c === ":") {
      if (last()) last().long = true; // ":" is Cantonese/Isan for ː
      continue;
    }
    if (c === "~" || c === "˜" || c === "～") {
      if (last()) last().sec |= SEC.nasalized;
      continue;
    }
    if (TONE_MARKS[c]) {
      if (last()) last().tone += TONE_MARKS[c];
      continue;
    }
    if (DIACRITICS[c]) {
      const p = last();
      if (p) {
        if (DIACRITICS[c] === SEC.rhotic && p.seg === "ə") p.seg = "ɚ";
        else if (DIACRITICS[c] === SEC.rhotic && p.seg === "ɜ") p.seg = "ɝ";
        else p.sec |= DIACRITICS[c];
      }
      continue;
    }
    if (/[\p{M}\u02B0-\u02FF]/u.test(c)) continue; // stray diacritic

    let seg = c;
    if (chars[i + 1] && DIGRAPHS.has(c + chars[i + 1])) {
      seg = c + chars[i + 1];
      i += 1;
    }
    const phone: Phone = { seg, stress: 0, tone: "", long: false, sec: 0 };
    if (isVowel(seg) && pendingStress) {
      phone.stress = pendingStress;
      pendingStress = 0;
    }
    phones.push(phone);
  }
  return phones;
}

// ---------------------------------------------------------------------------
// Similarity

// One small penalty for every suprasegmental / secondary distinction: stress
// mismatch, tone mismatch, length mismatch, each differing diacritic.
// Grounding (docs/issue-3-similarity-ranking.md §6.2):
//  - ALINE salience weights: voicing 5, aspiration 5, length 0-1, vs manner 50
//    and place 40 - i.e. all of these are an order of magnitude below a manner
//    or place change (Kondrak 2002, NLTK port).
//  - Karhila et al. 2019 fit error weights to human ratings: voicing 0.38,
//    length 0.44, vs fricative->stop 0.85 - length is voicing-scale, not
//    manner-scale; and their annotators did not use prosody as a criterion
//    for short words.
//  - ASJP drops tone entirely and treats secondary articulations (kʷ, ") as
//    free co-position modifiers (Holman et al. 2008).
// 0.1 is the smallest round value that keeps minimal pairs distinct after
// integer rounding even for long words (0.1/20 phones = 0.5% -> 99, not 100).
const SOFT = 0.1;

// A category that is unmarked throughout one sequence is treated as
// unspecified rather than as a mismatch (e.g. an IPA query typed without
// stress or tone marks).
function substitutionCost(a: Phone, b: Phone, stressMatters: boolean, toneMatters: boolean): number {
  let cost = baseCost(a.seg, b.seg);
  const bothVowels = isVowel(a.seg) && isVowel(b.seg);

  // A schwa can stand in for any unstressed vowel (vowel reduction; the most
  // frequent alignment in ipa-dict pronunciation variants).
  if (bothVowels && ((a.seg === "ə" && !b.stress) || (b.seg === "ə" && !a.stress)))
    cost = Math.min(cost, 0.35);
  if (stressMatters && bothVowels && a.stress !== b.stress) cost += SOFT;
  if (toneMatters && a.tone !== b.tone) cost += SOFT;
  if (a.long !== b.long) cost += SOFT;
  cost += Math.min(3 * SOFT, SOFT * bitCount(a.sec ^ b.sec));
  return Math.min(cost, 1);
}

// Reusable DP buffers (two rows), sized up on demand.
let dpA = new Float64Array(32);
let dpB = new Float64Array(32);

function editDistance(a: Phone[], b: Phone[], cost: (x: Phone, y: Phone) => number): number {
  const m = a.length, n = b.length;
  if (n + 1 > dpA.length) {
    dpA = new Float64Array(n + 1);
    dpB = new Float64Array(n + 1);
  }
  let prev = dpA, cur = dpB;
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1, // deletion
        cur[j - 1] + 1, // insertion
        prev[j - 1] + cost(a[i - 1], b[j - 1]), // substitution
      );
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

// Similarity of two phone sequences: 0-100, 100 = identical.
export function similarity(a: Phone[], b: Phone[]): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 100;
  const stressMatters = a.some((p) => p.stress > 0) && b.some((p) => p.stress > 0);
  const toneMatters = a.some((p) => p.tone !== "") && b.some((p) => p.tone !== "");
  const d = editDistance(a, b, (x, y) => substitutionCost(x, y, stressMatters, toneMatters));
  return Math.max(0, Math.round((1 - d / maxLen) * 100));
}

// ---------------------------------------------------------------------------
// Fast scoring path (compiled phones + table lookup)
//
// The public similarity() above is direct and easy to read, but search scores
// a whole dictionary (125k+ entries on en_US). Recomputing baseCost through a
// nested Map and re-reading Phone objects for every DP cell dominates the
// search loop. At load time we compile each pronunciation into flat typed
// arrays and precompute the segment-pair base cost matrix, then inline the
// same costs into a cutoff-aware DP.

const KNOWN_SEGMENTS = [
  ...new Set([...Object.keys(VOWELS), ...Object.keys(CONSONANTS)]),
];

const segIdByString = new Map<string, number>();
const segStringById: string[] = [];
let segMatrixCapacity = 256;
let segMatrix = new Float64Array(segMatrixCapacity * segMatrixCapacity);
segMatrix.fill(1);

function registerSegment(seg: string): number {
  const existing = segIdByString.get(seg);
  if (existing !== undefined) return existing;

  const id = segStringById.length;
  if (id >= segMatrixCapacity) {
    const oldMatrix = segMatrix;
    const oldCapacity = segMatrixCapacity;
    segMatrixCapacity *= 2;
    segMatrix = new Float64Array(segMatrixCapacity * segMatrixCapacity);
    segMatrix.fill(1);
    for (let i = 0; i < id; i++) {
      for (let j = 0; j < id; j++) {
        segMatrix[i * segMatrixCapacity + j] = oldMatrix[i * oldCapacity + j];
      }
    }
  }

  segIdByString.set(seg, id);
  segStringById.push(seg);
  segMatrix[id * segMatrixCapacity + id] = 0;
  for (let j = 0; j < id; j++) {
    const cost = baseCost(seg, segStringById[j]);
    segMatrix[id * segMatrixCapacity + j] = cost;
    segMatrix[j * segMatrixCapacity + id] = cost;
  }
  return id;
}

for (const seg of KNOWN_SEGMENTS) registerSegment(seg);
const SCHWA_ID = registerSegment("ə");

const toneIdByString = new Map<string, number>();
let nextToneId = 1;
function getToneId(tone: string): number {
  if (!tone) return 0;
  let id = toneIdByString.get(tone);
  if (id === undefined) {
    id = nextToneId++;
    toneIdByString.set(tone, id);
  }
  return id;
}

// sec uses bits 0-20, so split the popcount into two 16-bit table lookups.
const POPCOUNT = new Uint8Array(1 << 16);
for (let i = 1; i < POPCOUNT.length; i++) {
  POPCOUNT[i] = POPCOUNT[i >> 1] + (i & 1);
}

type CompiledSequence = {
  seg: Int32Array;
  stress: Uint8Array;
  long: Uint8Array;
  sec: Int32Array;
  vowel: Uint8Array;
  tone: Int32Array;
  n: number;
  hasStress: boolean;
  hasTone: boolean;
};

function compileSequence(tokens: Phone[]): CompiledSequence {
  const n = tokens.length;
  const seg = new Int32Array(n);
  const stress = new Uint8Array(n);
  const long = new Uint8Array(n);
  const sec = new Int32Array(n);
  const vowel = new Uint8Array(n);
  const tone = new Int32Array(n);
  let hasStress = false;
  let hasTone = false;
  for (let i = 0; i < n; i++) {
    const p = tokens[i];
    seg[i] = registerSegment(p.seg);
    stress[i] = p.stress;
    long[i] = p.long ? 1 : 0;
    sec[i] = p.sec;
    vowel[i] = p.seg in VOWELS ? 1 : 0;
    tone[i] = getToneId(p.tone);
    if (p.stress > 0) hasStress = true;
    if (p.tone) hasTone = true;
  }
  return { seg, stress, long, sec, vowel, tone, n, hasStress, hasTone };
}

type CompiledDictionary = {
  seg: Int32Array;
  stress: Uint8Array;
  long: Uint8Array;
  sec: Int32Array;
  vowel: Uint8Array;
  tone: Int32Array;
  entryStart: Int32Array;
  variantStart: Int32Array;
  variantLength: Int32Array;
  variantFlags: Uint8Array; // bit 0 = hasStress, bit 1 = hasTone
  variantIpaIndex: Uint16Array;
};

function compileDictionary(entries: PreparedEntry[]): CompiledDictionary {
  let totalPhones = 0;
  let totalVariants = 0;
  for (const entry of entries) {
    for (const tokens of entry.tokens) {
      totalPhones += tokens.length;
      totalVariants++;
    }
  }

  const seg = new Int32Array(totalPhones);
  const stress = new Uint8Array(totalPhones);
  const long = new Uint8Array(totalPhones);
  const sec = new Int32Array(totalPhones);
  const vowel = new Uint8Array(totalPhones);
  const tone = new Int32Array(totalPhones);
  const entryStart = new Int32Array(entries.length + 1);
  const variantStart = new Int32Array(totalVariants);
  const variantLength = new Int32Array(totalVariants);
  const variantFlags = new Uint8Array(totalVariants);
  const variantIpaIndex = new Uint16Array(totalVariants);

  let phoneIndex = 0;
  let variantIndex = 0;
  for (let e = 0; e < entries.length; e++) {
    entryStart[e] = variantIndex;
    const tokensList = entries[e].tokens;
    for (let k = 0; k < tokensList.length; k++) {
      const tokens = tokensList[k];
      variantStart[variantIndex] = phoneIndex;
      variantLength[variantIndex] = tokens.length;
      variantIpaIndex[variantIndex] = k;
      let flags = 0;
      for (let t = 0; t < tokens.length; t++) {
        const p = tokens[t];
        seg[phoneIndex] = registerSegment(p.seg);
        stress[phoneIndex] = p.stress;
        long[phoneIndex] = p.long ? 1 : 0;
        sec[phoneIndex] = p.sec;
        vowel[phoneIndex] = p.seg in VOWELS ? 1 : 0;
        tone[phoneIndex] = getToneId(p.tone);
        if (p.stress > 0) flags |= 1;
        if (p.tone) flags |= 2;
        phoneIndex++;
      }
      variantFlags[variantIndex] = flags;
      variantIndex++;
    }
  }
  entryStart[entries.length] = variantIndex;

  return {
    seg,
    stress,
    long,
    sec,
    vowel,
    tone,
    entryStart,
    variantStart,
    variantLength,
    variantFlags,
    variantIpaIndex,
  };
}

const compiledByDictionary = new WeakMap<PreparedEntry[], CompiledDictionary>();

function getCompiledDictionary(entries: PreparedEntry[]): CompiledDictionary {
  let compiled = compiledByDictionary.get(entries);
  if (!compiled) {
    compiled = compileDictionary(entries);
    compiledByDictionary.set(entries, compiled);
  }
  return compiled;
}

// Separate reusable DP rows so the fast path never clashes with similarity().
let fastDpA = new Float64Array(32);
let fastDpB = new Float64Array(32);

// Returns the exact raw similarity (0-100), or -(upperBound + 1) when the DP
// is abandoned because the candidate cannot reach the current top-1,000 score.
// The upper bound is a cheap fuzzy score used only beyond the exact cutoff.
function fastSimilarity(
  q: CompiledSequence,
  dict: CompiledDictionary,
  variant: number,
  stressMatters: boolean,
  toneMatters: boolean,
  maxD: number,
): number {
  const m = q.n;
  const n = dict.variantLength[variant];
  const maxLen = m > n ? m : n;
  if (maxLen === 0) return 100;
  if (Math.abs(m - n) > maxD) {
    return -1 - Math.round((100 * Math.min(m, n)) / maxLen);
  }
  if (n + 1 > fastDpA.length) {
    fastDpA = new Float64Array(n + 1);
    fastDpB = new Float64Array(n + 1);
  }

  const start = dict.variantStart[variant];
  const cSeg = dict.seg;
  const cStress = dict.stress;
  const cLong = dict.long;
  const cSec = dict.sec;
  const cVowel = dict.vowel;
  const cTone = dict.tone;
  const matrix = segMatrix;
  const stride = segMatrixCapacity;
  const qSeg = q.seg;
  const qStress = q.stress;
  const qLong = q.long;
  const qSec = q.sec;
  const qVowel = q.vowel;
  const qTone = q.tone;

  let prev = fastDpA;
  let cur = fastDpB;
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    let rowMin = i;
    const qi = i - 1;
    const qSegI = qSeg[qi];
    const qVowelI = qVowel[qi];
    const qStressI = qStress[qi];
    const qLongI = qLong[qi];
    const qSecI = qSec[qi];
    const qToneI = qTone[qi];
    const rowOffset = qSegI * stride;

    for (let j = 1; j <= n; j++) {
      const ci = start + j - 1;
      const cSegJ = cSeg[ci];
      let cost = matrix[rowOffset + cSegJ];
      const cVowelJ = cVowel[ci];
      if (
        qVowelI &&
        cVowelJ &&
        ((qSegI === SCHWA_ID && !cStress[ci]) ||
          (cSegJ === SCHWA_ID && !qStressI))
      ) {
        if (cost > 0.35) cost = 0.35;
      }
      if (stressMatters && qVowelI && cVowelJ && qStressI !== cStress[ci]) {
        cost += SOFT;
      }
      if (toneMatters && qToneI !== cTone[ci]) cost += SOFT;
      if (qLongI !== cLong[ci]) cost += SOFT;
      const secDiff = qSecI ^ cSec[ci];
      cost += Math.min(
        3 * SOFT,
        SOFT * (POPCOUNT[secDiff & 0xffff] + POPCOUNT[secDiff >>> 16]),
      );
      if (cost > 1) cost = 1;

      const v = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + cost,
      );
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }

    if (rowMin > maxD) {
      const upper = Math.max(
        0,
        Math.round((1 - rowMin / maxLen) * 100),
      );
      return -1 - upper;
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }

  return Math.max(0, Math.round((1 - prev[n] / maxLen) * 100));
}

// ---------------------------------------------------------------------------
// Dictionary search (ranking is purely phonetic: rare words are never
// demoted, ties break alphabetically so results are deterministic)

// Empirical calibration for displayed scores. Raw similarity is a ratio of
// edit distance to *maximal* edit cost, but the results users actually see are
// the first 1,000 returned. Measured over 226 sampled en_US queries x their
// first 1,000 matches (226k result pairs), raw first-1,000 scores have
// percentiles p1=62, p5=66, p25=73, p50=78, p75=83, p95=89, p99=94 (and 58 at
// the bottom of the observed range). Mapping through that empirical
// distribution spreads the useful results across the displayed scale instead
// of compressing them (the old chance-level curve put most first-1,000
// results in about 50-80%).
//
// The table tracks the observed cumulative percentages, floored at raw <= 57
// -> 0% and kept strictly increasing for raw >= 58 so displayed ordering still
// reflects raw ordering without collisions (raw 100 is the only 100%).
const EMPIRICAL_SCORES_FOR_RAW_58_TO_100 = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 25, 29, 34, 40, 45, 50, 55,
  60, 65, 69, 74, 78, 83, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97,
  98, 99, 100,
];

const EMPIRICAL_SCORE_BY_RAW = new Uint8Array(101);
for (let i = 0; i < EMPIRICAL_SCORES_FOR_RAW_58_TO_100.length; i++) {
  EMPIRICAL_SCORE_BY_RAW[58 + i] = EMPIRICAL_SCORES_FOR_RAW_58_TO_100[i];
}

export function calibrateScore(raw: number): number {
  const index = Math.max(0, Math.min(100, Math.round(raw)));
  return EMPIRICAL_SCORE_BY_RAW[index];
}

// Reverse lookup from displayed score to the smallest raw score that rounds
// to it (or higher). Used to turn the current top-1,000 display cutoff back
// into an edit-distance cutoff for fastSimilarity().
const DISPLAY_FOR_RAW = new Uint8Array(101);
const MIN_RAW_FOR_DISPLAY = new Int16Array(101).fill(101);
for (let raw = 0; raw <= 100; raw++) {
  const display = calibrateScore(raw);
  DISPLAY_FOR_RAW[raw] = display;
  if (MIN_RAW_FOR_DISPLAY[display] > raw) {
    MIN_RAW_FOR_DISPLAY[display] = raw;
  }
}
for (let display = 99; display >= 0; display--) {
  if (MIN_RAW_FOR_DISPLAY[display] > 100) {
    MIN_RAW_FOR_DISPLAY[display] = MIN_RAW_FOR_DISPLAY[display + 1];
  }
}

// Search reranks the exact top 1,000 (the display limit) and leaves results
// past that cutoff with the cheap fuzzy upper-bound score from the abandoned
// DP. The top 1,000 scores and ordering are identical to exhaustive scoring.
export const EXACT_RESULT_LIMIT = 1000;

type HeapEntry = {
  index: number;
  word: string;
  raw: number;
  display: number;
};

function isWorse(a: HeapEntry, b: HeapEntry): boolean {
  if (a.display !== b.display) return a.display < b.display;
  if (a.word !== b.word) return a.word > b.word;
  return a.index > b.index;
}

export type PreparedEntry = { word: string; ipas: string[]; tokens: Phone[][] };
export type ScoredEntry = { word: string; ipa: string; score: number };

// Tokenize and compile once at load time so searches don't re-tokenize or
// rebuild phone metadata for the dictionary.
export function prepareDictionary(entries: DictionaryEntry[]): PreparedEntry[] {
  const prepared = entries.map((e) => ({
    word: e.word,
    ipas: e.ipas,
    tokens: e.ipas.map(tokenize),
  }));
  compiledByDictionary.set(prepared, compileDictionary(prepared));
  return prepared;
}

export function search(entries: PreparedEntry[], queryIpas: string[], minScore = 30): ScoredEntry[] {
  const compiled = getCompiledDictionary(entries);
  const queries = queryIpas.map((ipa) => compileSequence(tokenize(ipa)));
  const rawScores = new Int16Array(entries.length);
  const ipaIndexes = new Uint16Array(entries.length);
  const heap: HeapEntry[] = [];
  const minRaw = Math.max(0, Math.floor(minScore) + 1);

  const pushHeap = (item: HeapEntry) => {
    if (heap.length < EXACT_RESULT_LIMIT) {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (!isWorse(heap[i], heap[parent])) break;
        [heap[i], heap[parent]] = [heap[parent], heap[i]];
        i = parent;
      }
      return;
    }
    if (!isWorse(heap[0], item)) return;
    heap[0] = item;
    let i = 0;
    for (;;) {
      const left = i * 2 + 1;
      const right = left + 1;
      let worst = i;
      if (left < heap.length && isWorse(heap[left], heap[worst])) worst = left;
      if (right < heap.length && isWorse(heap[right], heap[worst])) worst = right;
      if (worst === i) break;
      [heap[i], heap[worst]] = [heap[worst], heap[i]];
      i = worst;
    }
  };

  for (let index = 0; index < entries.length; index++) {
    const thresholdRaw =
      heap.length < EXACT_RESULT_LIMIT
        ? minRaw
        : Math.max(minRaw, MIN_RAW_FOR_DISPLAY[heap[0].display]);

    let bestExact = -1;
    let bestUpper = -1;
    let bestExactIpa = 0;
    let bestUpperIpa = 0;
    const variantEnd = compiled.entryStart[index + 1];
    for (let qIndex = 0; qIndex < queries.length; qIndex++) {
      const q = queries[qIndex];
      for (let vi = compiled.entryStart[index]; vi < variantEnd; vi++) {
        const n = compiled.variantLength[vi];
        const maxLen = q.n > n ? q.n : n;
        const maxD =
          maxLen * (1 - (thresholdRaw - 0.5) / 100) + 1e-9;
        const flags = compiled.variantFlags[vi];
        const result = fastSimilarity(
          q,
          compiled,
          vi,
          q.hasStress && (flags & 1) !== 0,
          q.hasTone && (flags & 2) !== 0,
          maxD,
        );
        if (result >= 0) {
          if (result > bestExact) {
            bestExact = result;
            bestExactIpa = compiled.variantIpaIndex[vi];
          }
        } else {
          const upper = -result - 1;
          if (upper > bestUpper) {
            bestUpper = upper;
            bestUpperIpa = compiled.variantIpaIndex[vi];
          }
        }
      }
    }

    if (bestExact >= 0) {
      rawScores[index] = bestExact;
      ipaIndexes[index] = bestExactIpa;
      if (bestExact >= thresholdRaw) {
        const item = entries[index];
        pushHeap({
          index,
          word: item.word,
          raw: bestExact,
          display: DISPLAY_FOR_RAW[bestExact],
        });
      }
    } else {
      // Abandoned candidates get a cheap fuzzy upper-bound score. Clamp it
      // below the cutoff so tail results can never outrank the exact top 1,000.
      const fuzzy = Math.max(
        0,
        Math.min(bestUpper >= 0 ? bestUpper : 0, thresholdRaw - 1),
      );
      rawScores[index] = fuzzy;
      ipaIndexes[index] = bestUpperIpa;
    }
  }

  const results: ScoredEntry[] = [];
  for (let index = 0; index < entries.length; index++) {
    const raw = rawScores[index];
    // minScore filters on the raw score (relevance); the score carried in
    // the result is calibrated for display.
    if (raw <= minScore) continue;
    const item = entries[index];
    const ipa = item.ipas[ipaIndexes[index]] ?? item.ipas[0] ?? "";
    results.push({ word: item.word, ipa, score: calibrateScore(raw) });
  }
  results.sort((a, b) => b.score - a.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
  return results;
}
