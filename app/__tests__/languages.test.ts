import {
  ASR_LANGUAGES,
  DEFAULT_LANGUAGE,
  LANGUAGE_EXAMPLES,
  LANGUAGES,
  getLanguageExamples,
  getLanguageName,
  getLanguageTag,
  isIpaQuery,
} from "../languages";

describe("language metadata", () => {
  it("lists 30 languages with examples for each and English as the default", () => {
    expect(LANGUAGES).toHaveLength(30);
    expect(DEFAULT_LANGUAGE).toBe("en_US");
    for (const { code } of LANGUAGES) {
      expect(LANGUAGE_EXAMPLES[code]?.length).toBeGreaterThan(0);
    }
  });

  it("only offers voice search for English dictionaries", () => {
    expect([...ASR_LANGUAGES].sort()).toEqual(["en_UK", "en_US"]);
  });

  it("falls back gracefully for unknown languages", () => {
    expect(getLanguageExamples("unknown")).toBe(LANGUAGE_EXAMPLES.en_US);
    expect(getLanguageTag("fr_QC")).toBe("fr-CA");
    expect(getLanguageTag("de")).toBe("de");
    expect(getLanguageName("en_UK")).toBe("English (UK)");
    expect(getLanguageName("unknown")).toBe("unknown");
  });

  it("recognizes IPA queries with delimiters or IPA characters", () => {
    expect(isIpaQuery("/ˈwɔtɝ/")).toBe(true);
    expect(isIpaQuery("[wɔtɝ]")).toBe(true);
    expect(isIpaQuery("ˈwɔtɝ")).toBe(true);
    expect(isIpaQuery("⟨ka⟩")).toBe(true);
    expect(isIpaQuery("／ka／")).toBe(true);
    expect(isIpaQuery("ɲuᵐɓa")).toBe(true);
    expect(isIpaQuery("ɗa")).toBe(true);
    expect(isIpaQuery("water")).toBe(false);
    expect(isIpaQuery("café")).toBe(false);
  });
});
