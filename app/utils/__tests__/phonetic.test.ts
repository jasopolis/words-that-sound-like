import { readFileSync } from "fs";
import { join } from "path";

import {
  calibrateScore,
  prepareDictionary,
  search,
  similarity,
  tokenize,
} from "../phonetic";
import { parseDictionaryLine, type DictionaryEntry } from "../dictionary";

const segs = (ipa: string) => tokenize(ipa).map((p) => p.seg);
const sim = (a: string, b: string) => similarity(tokenize(a), tokenize(b));

function loadFixture() {
  const lines = readFileSync(
    join(__dirname, "fixtures", "en_US-sample.txt"),
    "utf8",
  )
    .split("\n")
    .filter(Boolean);
  return prepareDictionary(
    lines
      .map(parseDictionaryLine)
      .filter((item): item is DictionaryEntry => Boolean(item)),
  );
}

// ---------------------------------------------------------------------------
// tokenize: per-language spot checks (docs/issue-3-similarity-ranking.md §6.2)

describe("tokenize", () => {
  it("segments English with digraphs and puts stress on the nucleus", () => {
    const phones = tokenize("/ˈhɛloʊ/");
    expect(phones.map((p) => p.seg)).toEqual(["h", "ɛ", "l", "oʊ"]);
    expect(phones[1].stress).toBe(1);
  });

  it("keeps contrastive vowel length (Arabic, Swedish, Finnish)", () => {
    expect(sim("/aːb/", "/ab/")).toBe(95);
    expect(sim("/aːb/", "/aːb/")).toBe(100);
  });

  it("treats ASCII and curly apostrophes as primary stress", () => {
    const ascii = tokenize("/'dʒeɪs/");
    expect(ascii.map((p) => p.seg)).toEqual(["dʒ", "eɪ", "s"]);
    expect(ascii[1].stress).toBe(1);
    expect(tokenize("/’dʒeɪs/")).toEqual(ascii);
    expect(sim("/'dʒeɪs/", "/dʒeɪs/")).toBe(100);
  });

  it("folds confusable and legacy IPA/ASCII characters", () => {
    expect(sim("/ǝ/", "/ə/")).toBe(100);
    expect(sim("/αεγφ/", "/ɑɛɣɸ/")).toBe(100);
    expect(sim("/ɩɷ/", "/ɪʊ/")).toBe(100);
    expect(sim("/?a/", "/ʔa/")).toBe(100);
  });

  it("expands affricate ligatures to digraphs", () => {
    for (const [ligature, digraph] of [
      ["ʦ", "ts"], ["ʣ", "dz"], ["ʧ", "tʃ"],
      ["ʤ", "dʒ"], ["ʨ", "tɕ"], ["ʥ", "dʑ"],
    ]) {
      expect(segs(`/${ligature}a/`)).toEqual([digraph, "a"]);
      expect(sim(`/${ligature}a/`, `/${digraph}a/`)).toBe(100);
    }
  });

  it("accepts lookalike stress, length, and nasal marks", () => {
    for (const mark of ["ˈ", "'", "’", "‘", "´", "′", "ʹ", "＇"]) {
      expect(tokenize(`/${mark}dʒeɪs/`)[1].stress).toBe(1);
    }
    expect(sim("/a꞉b/", "/aːb/")).toBe(100);
    expect(sim("/a：b/", "/aːb/")).toBe(100);
    expect(sim("/a∶b/", "/aːb/")).toBe(100);
    expect(sim("/a˸b/", "/aːb/")).toBe(100);
    expect(sim("/pa~/", "/pã/")).toBe(100);
    expect(sim("/pa~/", "/pa/")).toBe(95);
  });

  it("treats commas as secondary stress inside delimited IPA", () => {
    expect(tokenize("/,dʒeɪs/")[1].stress).toBe(2);
    expect(sim("/æn,əˈmæɫ/", "/ænəˈmæɫ/")).toBeLessThan(100); // stress still matters
    expect(sim("/æn,əˈmæɫ/", "/ænˌəˈmæɫ/")).toBe(100);
  });

  it("handles rhotic hooks like the ɚ/ɝ vowel symbols", () => {
    expect(sim("/ə˞/", "/ɚ/")).toBe(100);
    expect(sim("/ɜ˞/", "/ɝ/")).toBe(100);
    expect(sim("/ɜʳ/", "/ɝ/")).toBe(100);
    expect(sim("/a˞/", "/a/")).toBeLessThan(100);
  });

  it("knows implosives, lateral flap, and voiceless labial-velar", () => {
    expect(sim("/ɗa/", "/da/")).toBe(100);
    expect(sim("/ʄa/", "/ɟa/")).toBe(100);
    expect(sim("/ɠa/", "/ɡa/")).toBe(100);
    expect(sim("/ʛa/", "/ɢa/")).toBe(100);
    expect(sim("/ɺa/", "/la/")).toBeGreaterThan(90);
    expect(sim("/ʍa/", "/wa/")).toBeGreaterThan(90);
  });

  it("expands superscript nasals and schwa", () => {
    expect(segs("/ɲuᵐɓa/")).toEqual(["ɲ", "u", "m", "ɓ", "a"]);
    expect(sim("/ɲuᵐɓa/", "/ɲumɓa/")).toBe(100);
    expect(segs("/aⁿta/")).toEqual(["a", "n", "t", "a"]);
    expect(sim("/ᵊ/", "/ə/")).toBe(100);
  });

  it("skips invisible spaces, brackets, quotes, and dash variants", () => {
    const clean = tokenize("/dʒeɪs/");
    for (const wrapped of [
      "⟨/dʒeɪs/⟩", "(/dʒeɪs/)", "{/dʒeɪs/}", '"dʒeɪs"', "“dʒeɪs”",
      "／dʒeɪs／", "/dʒeɪs\u00A0/", "/dʒeɪs\u200B/", "/dʒeɪs\uFEFF/",
      "/dʒeɪs—/", "/dʒeɪs–/",
    ]) {
      expect(tokenize(wrapped)).toEqual(clean);
    }
  });

  it("reads ASCII ':' as length (Cantonese/Isan files)", () => {
    expect(sim("/a:b/", "/aːb/")).toBe(100);
    expect(sim("/a:b/", "/ab/")).toBe(95);
  });

  it("collects tone letters instead of junk tokens (Chinese, Vietnamese)", () => {
    expect(tokenize("/i˥˥/")).toHaveLength(1);
    expect(tokenize("/i˥˥/")[0].tone).toBe("55");
    // interior spaces in multi-character entries are separators, not phones
    expect(tokenize("/i˥˩ pu˧˥/").map((p) => p.seg)).toEqual(["i", "p", "u"]);
    expect(sim("/a˥/", "/a˧/")).toBeLessThan(100); // tone contrast survives
  });

  it("treats unmarked tone/stress in one input as unspecified", () => {
    expect(sim("/a˥/", "/a/")).toBe(100);
    expect(sim("lʌv", "/ˈlʌv/")).toBe(100);
    expect(sim("/ˈlʌv/", "/ˌlʌv/")).toBeLessThan(100);
  });

  it("resolves tie bars (Korean affricates)", () => {
    expect(segs("/t͡ʃa/")).toEqual(["tʃ", "a"]);
  });

  it("attaches combining diacritics (German diphthongs, French nasals)", () => {
    expect(segs("/ˈtaʊ̯zn̩t/")).toEqual(["t", "aʊ", "z", "n", "t"]);
    expect(segs("/afasɔ̃/")).toEqual(["a", "f", "a", "s", "ɔ"]);
    expect(segs("/a\u0334/")).toEqual(["a"]); // stray diacritic skipped
  });

  it("normalizes precomposed and decomposed diacritics alike", () => {
    expect(tokenize("/põ/")).toEqual(tokenize("/po\u0303/"));
    expect(sim("/põ/", "/po/")).toBe(95);
    expect(tokenize("/ă/")).toEqual(tokenize("/a\u0306/"));
    expect(tokenize("/c\u0327/")).toEqual(tokenize("/ç/"));
  });

  it("attaches modifier and tone diacritics", () => {
    expect(sim("/kʰa/", "/ka/")).toBe(95);
    expect(tokenize("/á/")[0].tone).toBe("4");
    expect(sim("/a˦/", "/á/")).toBe(100);
  });

  it("skips Swedish pitch accents and syllable dots", () => {
    expect(segs("/²ˈɑːɪnkˈɔmːst/")).toEqual(["ɑ", "ɪ", "n", "k", "ɔ", "m", "s", "t"]);
  });

  it("munches Japanese/Korean affricate digraphs", () => {
    const phones = tokenize("/tɕoɴmage/");
    expect(phones[0].seg).toBe("tɕ");
    expect(phones).toHaveLength(7);
  });

  it("falls back to single characters for unknown symbols", () => {
    expect(segs("/ȸȸa/")).toEqual(["ȸ", "ȸ", "a"]);
    expect(sim("/ȸa/", "/a/")).toBeLessThan(100); // still scores, never crashes
  });
});

// ---------------------------------------------------------------------------
// similarity: cost behavior

describe("similarity", () => {
  it("returns 100 for identical input and empty input", () => {
    expect(sim("/ˈhɛloʊ/", "/ˈhɛloʊ/")).toBe(100);
    expect(sim("", "")).toBe(100);
  });

  it("charges less for near misses than unrelated phones", () => {
    expect(sim("pa", "ba")).toBeGreaterThan(90); // voicing only (ALINE: voice 5/90)
    expect(sim("ta", "sa")).toBeGreaterThan(85); // manner, one step
    expect(sim("pa", "ki")).toBeLessThan(70); // everything differs
    expect(sim("i", "ɪ")).toBeGreaterThan(80); // vowel height only
    expect(sim("oʊ", "ə")).toBeGreaterThan(60); // schwa reduction
  });

  it("charges vowel-consonant substitutions more than any within-class pair", () => {
    expect(sim("pa", "aa")).toBeLessThan(sim("pa", "ta"));
  });

  it("lets schwa stand in for unstressed vowels, not stressed ones", () => {
    expect(sim("/ə/", "/i/")).toBe(65);
    expect(sim("/ə/", "/ˈi/")).toBe(55);
  });

  it("scores sequences longer than the reusable DP buffers", () => {
    expect(sim("a".repeat(40), "a".repeat(40))).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// calibrateScore: empirical display scale from the first 1,000 results

describe("calibrateScore", () => {
  it("anchors identical at 100 and the below-first-1000 floor at 0", () => {
    expect(calibrateScore(100)).toBe(100);
    expect(calibrateScore(57)).toBe(0); // below observed first-1000 range
    expect(calibrateScore(40)).toBe(0);
    expect(calibrateScore(30)).toBe(0);
  });

  it("follows the empirical first-1000 raw-score distribution", () => {
    expect(calibrateScore(58)).toBe(1);
    expect(calibrateScore(62)).toBe(5); // ~p1
    expect(calibrateScore(66)).toBe(9); // ~p5
    expect(calibrateScore(70)).toBe(15);
    expect(calibrateScore(73)).toBe(29); // ~p25
    expect(calibrateScore(78)).toBe(55); // ~p50
    expect(calibrateScore(83)).toBe(78); // ~p75
    expect(calibrateScore(89)).toBe(89); // ~p95
    expect(calibrateScore(99)).toBe(99);
  });

  it("is strictly increasing above the floor so raw order stays visible", () => {
    for (let raw = 58; raw < 100; raw++) {
      expect(calibrateScore(raw + 1)).toBeGreaterThan(calibrateScore(raw));
    }
  });
});

// ---------------------------------------------------------------------------
// search: issue #3 regression, discovery guardrail, ranking guardrails

describe("search", () => {
  const dict = loadFixture();

  it("ranks onomatopoeia above angotti for the issue #3 query", () => {
    const results = search(dict, ["/ˈɑnoʊmɑdoʊpi/"]);
    const rank = (word: string) => results.findIndex((r) => r.word === word);
    expect(rank("onomatopeia")).toBeGreaterThan(-1);
    expect(rank("angotti")).toBeGreaterThan(-1);
    expect(rank("onomatopeia")).toBeLessThan(rank("angotti"));
    // Empirical scale: raw 78 is around the median first-1,000 result (55%)
    expect(results[rank("onomatopeia")].score).toBeGreaterThan(50);
  });

  it("keeps genuinely similar rare words visible (discovery guardrail)", () => {
    const top10 = search(dict, ["/ˈɑnoʊmɑdoʊpi/"])
      .slice(0, 10)
      .map((r) => r.word);
    expect(top10).toContain("nobatoshi");
    expect(top10).toContain("azzopardi");
  });

  it("returns the query word itself at 100 when present", () => {
    const results = search(dict, ["/naɪt/"]);
    expect(results[0].word).toBe("knight");
    expect(results[0].score).toBe(100);
  });

  it("reports calibrated scores: identical 100, below-chance tail 0", () => {
    const results = search(dict, ["/naɪt/"]);
    expect(results[0].score).toBe(100);
    expect(results[results.length - 1].score).toBe(0); // raw 31-40 -> 0
  });

  it("finds homophones and close neighbors for /naɪt/ with precision@10 >= 0.8", () => {
    const neighbors = new Set([
      "knight", "night", "nite", "might", "mite", "bite", "cite", "light",
      "rite", "write", "sight", "fight", "height", "tight", "white", "byte",
      "bight", "knipe", "knight's", "knights", "night's", "nights", "nights'",
    ]);
    const top10 = search(dict, ["/naɪt/"]).slice(0, 10).map((r) => r.word);
    const hits = top10.filter((w) => neighbors.has(w)).length;
    expect(hits / top10.length).toBeGreaterThanOrEqual(0.8);
  });

  it("sorts by descending score with a deterministic tie-break", () => {
    for (const q of ["/ˈwɔtɝ/", "/naɪt/", "/lʌv/", "/ˈɑnoʊmɑdoʊpi/"]) {
      const results = search(dict, [q]);
      for (let i = 1; i < results.length; i++) {
        const [a, b] = [results[i - 1], results[i]];
        if (a.score === b.score) expect(a.word < b.word).toBe(true);
        else expect(a.score).toBeGreaterThan(b.score);
      }
    }
  });

  it("matches the recorded top-20 for representative queries", () => {
    expect(
      search(dict, ["/ˈwɔtɝ/"])
        .slice(0, 20)
        .map((r) => r.word),
    ).toMatchInlineSnapshot(`
      [
        "water",
        "wasser",
        "walker",
        "wascher",
        "lawter",
        "raucher",
        "rosser",
        "rother",
        "vawter",
        "reuter",
        "roscher",
        "daughter",
        "whopper",
        "wachter",
        "walter",
        "water's",
        "watery",
        "walker's",
        "raucher's",
        "reuter's",
      ]
    `);
    expect(
      search(dict, ["/ˈɑnoʊmɑdoʊpi/"])
        .slice(0, 20)
        .map((r) => r.word),
    ).toMatchInlineSnapshot(`
      [
        "animosity",
        "nobatoshi",
        "onomatopeia",
        "anemometer",
        "etymology",
        "azzopardi",
        "tomasetti",
        "commodity",
        "giovannoni",
        "monogamy",
        "anonymity",
        "accomando",
        "armagost",
        "unabashedly",
        "accompany",
        "accusatory",
        "onomastic",
        "romagnoli",
        "accommodated",
        "accommodating",
      ]
    `);
  });

  it("fast search matches similarity() across stress, tone, length and diacritics", () => {
    const ipas = [
      "/ˈhɛloʊ/",
      "/hɛˈloʊ/",
      "/pʰa/",
      "/pa/",
      "/aː/",
      "/a/",
      "/a˥/",
      "/a˧/",
      "/t͡ʃa/",
      "/tʃa/",
      "/c\u0327a/",
      "/ç a/",
      "/aʊ̯/",
      "/aʊ/",
      "/ȸȸa/",
      "/a/",
    ];
    const sample = prepareDictionary(
      ipas.map((ipa, index) => ({ word: `w${index}`, ipas: [ipa] })),
    );
    for (const query of ipas) {
      const queryTokens = tokenize(query);
      const expected = new Map(
        sample.map((item) => {
          let raw = -1;
          let ipa = "";
          for (let i = 0; i < item.tokens.length; i++) {
            const s = similarity(queryTokens, item.tokens[i]);
            if (s > raw) {
              raw = s;
              ipa = item.ipas[i];
            }
          }
          return [item.word, { score: calibrateScore(raw), ipa }];
        }),
      );
      const results = search(sample, [query], -1);
      for (const result of results) {
        expect(result).toMatchObject(expected.get(result.word)!);
      }
      expect(results).toHaveLength(sample.length);
    }
  });

  it("scores every pronunciation variant and shows the best one", () => {
    const results = search(dict, ["/ˌɛtəˈmɑɫədʒi/"]);
    const etymology = results.find((r) => r.word === "etymology");
    expect(etymology?.score).toBe(100);
  });

  it("considers every query IPA variant", () => {
    expect(search(dict, ["/nɑt/", "/naɪt/"])[0].word).toBe("knight");
  });

  it("meets the latency budget on a 25k-entry dictionary", () => {
    const big: typeof dict = [];
    for (let i = 0; i < 100; i++) big.push(...dict);
    const t0 = Date.now();
    for (const q of ["/ˈwɔtɝ/", "/naɪt/", "/ˈɑnoʊmɑdoʊpi/"]) search(big, [q]);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("keeps exact scores for the first 1,000 and fuzzy scores past the cutoff", () => {
    const query = "/naɪt/";
    const entries = prepareDictionary([
      ...Array.from({ length: 1050 }, (_, index) => ({
        word: `near-${String(index).padStart(4, "0")}`,
        ipas: ["/naɪt/"],
      })),
      ...Array.from({ length: 100 }, (_, index) => ({
        word: `far-${String(index).padStart(4, "0")}`,
        ipas: ["/ˈwɔtɝ/"],
      })),
    ]);
    const queryTokens = tokenize(query);
    const exhaustiveExact: { word: string; ipa: string; score: number }[] = [];
    for (const item of entries) {
      let raw = -1;
      let ipa = "";
      for (let i = 0; i < item.tokens.length; i++) {
        const s = similarity(queryTokens, item.tokens[i]);
        if (s > raw) {
          raw = s;
          ipa = item.ipas[i];
        }
      }
      if (raw > 30) {
        exhaustiveExact.push({ word: item.word, ipa, score: calibrateScore(raw) });
      }
    }
    exhaustiveExact.sort(
      (a, b) =>
        b.score - a.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0),
    );

    const results = search(entries, [query]);
    expect(results.length).toBeGreaterThan(1000);
    expect(results.slice(0, 1000)).toEqual(exhaustiveExact.slice(0, 1000));

    const exactByWord = new Map(exhaustiveExact.map((r) => [r.word, r.score]));
    const tail = results.slice(1000);
    expect(tail.every((r) => r.score <= results[999].score)).toBe(true);
    expect(tail.some((r) => exactByWord.get(r.word) !== r.score)).toBe(true);
  });
});
