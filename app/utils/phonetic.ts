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
  t: [0.85, 1, 0], d: [0.85, 1, 1], ʈ: [0.8, 1, 0], ɖ: [0.8, 1, 1],
  k: [0.6, 1, 0], ɡ: [0.6, 1, 1], g: [0.6, 1, 1],
  q: [0.5, 1, 0], ɢ: [0.5, 1, 1], ʔ: [0.1, 1, 0],
  c: [0.7, 1, 0], ɟ: [0.7, 1, 1],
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
  ɾ: [0.85, 0.65, 1], ɽ: [0.8, 0.65, 1], r: [0.85, 0.7, 1], ʀ: [0.5, 0.7, 1],
  ʙ: [1, 0.7, 1], ʋ: [0.95, 0.6, 1],
  w: [1, 0.6, 1], ɥ: [1, 0.6, 1], j: [0.7, 0.6, 1], ɰ: [0.6, 0.6, 1],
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
]);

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
    ...ipa.normalize("NFD").toLowerCase().replaceAll("c\u0327", "ç"),
  ].filter((c) => c !== "͡" && c !== "͜");
  const last = () => phones[phones.length - 1];

  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (SKIP.has(c)) continue;
    if (c === "ˈ" || c === "'" || c === "’") {
      pendingStress = 1;
      continue;
    }
    if (c === "ˌ") {
      pendingStress = 2;
      continue;
    }
    if (c === "ː" || c === "ˑ" || c === ":") {
      if (last()) last().long = true; // ":" is Cantonese/Isan for ː
      continue;
    }
    if (TONE_MARKS[c]) {
      if (last()) last().tone += TONE_MARKS[c];
      continue;
    }
    if (DIACRITICS[c]) {
      if (last()) last().sec |= DIACRITICS[c];
      continue;
    }
    if (/[\u0300-\u036F\u02B0-\u02FF]/.test(c)) continue; // stray diacritic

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
// Dictionary search (ranking is purely phonetic: rare words are never
// demoted, ties break alphabetically so results are deterministic)

// Chance calibration for displayed scores. Raw similarity is a ratio of edit
// distance to *maximal* edit cost, but the average cost of a random phone
// mismatch is only ~0.4 (voicing 0.06, one manner step 0.22, vowel shifts
// 0.1-0.35), so unrelated words still score ~40: measured against the full
// en_US ipa-dict (126k entries), the mean raw score of a query over the
// whole dictionary is 39-43. Uncalibrated, every result worth scrolling
// through therefore sits compressed in an ~84-100 band. calibrateScore()
// re-anchors the displayed percentage so 0% means "sounds unrelated" and
// 100% means identical; ranking and the relevance cutoff still use the raw
// score, so this only stretches the scale.
const CHANCE_LEVEL = 40;

export function calibrateScore(raw: number): number {
  return Math.round((100 * Math.max(0, raw - CHANCE_LEVEL)) / (100 - CHANCE_LEVEL));
}

export type PreparedEntry = { word: string; ipas: string[]; tokens: Phone[][] };
export type ScoredEntry = { word: string; ipa: string; score: number };

// Tokenize once at load time so searches don't re-tokenize the dictionary.
export function prepareDictionary(entries: DictionaryEntry[]): PreparedEntry[] {
  return entries.map((e) => ({ word: e.word, ipas: e.ipas, tokens: e.ipas.map(tokenize) }));
}

export function search(entries: PreparedEntry[], queryIpas: string[], minScore = 30): ScoredEntry[] {
  const queries = queryIpas.map(tokenize);
  const results: ScoredEntry[] = [];
  for (const item of entries) {
    let score = -1;
    let ipa = "";
    for (const q of queries) {
      for (let i = 0; i < item.tokens.length; i++) {
        const s = similarity(q, item.tokens[i]);
        if (s > score) {
          score = s;
          ipa = item.ipas[i];
        }
      }
    }
    // minScore filters on the raw score (relevance); the score carried in
    // the result is calibrated for display.
    if (score > minScore) results.push({ word: item.word, ipa, score: calibrateScore(score) });
  }
  results.sort((a, b) => b.score - a.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
  return results;
}
