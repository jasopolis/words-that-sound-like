export type Language = {
  code: string;
  name: string;
};

// Dictionary options, in the order shown in the language picker.
export const LANGUAGES: Language[] = [
  { code: "ar", name: "Arabic" },
  { code: "de", name: "German" },
  { code: "en_UK", name: "English (UK)" },
  { code: "en_US", name: "English (US)" },
  { code: "eo", name: "Esperanto" },
  { code: "es_ES", name: "Spanish (Spain)" },
  { code: "es_MX", name: "Spanish (Mexico)" },
  { code: "fa", name: "Persian" },
  { code: "fi", name: "Finnish" },
  { code: "fr_FR", name: "French (France)" },
  { code: "fr_QC", name: "French (Quebec)" },
  { code: "is", name: "Icelandic" },
  { code: "ja", name: "Japanese" },
  { code: "km", name: "Khmer" },
  { code: "ko", name: "Korean" },
  { code: "ma", name: "Malay" },
  { code: "nb", name: "Norwegian Bokmål" },
  { code: "nl", name: "Dutch" },
  { code: "or", name: "Odia" },
  { code: "pt_BR", name: "Portuguese (Brazil)" },
  { code: "ro", name: "Romanian" },
  { code: "sv", name: "Swedish" },
  { code: "sw", name: "Swahili" },
  { code: "tts", name: "Isan" },
  { code: "vi_C", name: "Vietnamese (Central)" },
  { code: "vi_N", name: "Vietnamese (Northern)" },
  { code: "vi_S", name: "Vietnamese (Southern)" },
  { code: "yue", name: "Cantonese" },
  { code: "zh_hans", name: "Mandarin (Simplified)" },
  { code: "zh_hant", name: "Mandarin (Traditional)" },
];

export const DEFAULT_LANGUAGE = "en_US";

// Language-specific example queries with their pronunciation from ipa-dict.
// The IPA query itself shows an explanatory subtitle instead of a transcription.
export type LanguageExample = readonly [query: string, ipa?: string];

export const LANGUAGE_EXAMPLES: Record<string, readonly LanguageExample[]> = {
  ar: [["كتاب", "/kitaːb/"], ["ماء", "/maːʔ/"], ["شمس", "/ʃams/"]],
  de: [["Haus", "/haʊ̯s/"], ["Buch", "/buːx/"], ["Wasser", "/ˈvasɐ/"]],
  en_UK: [["water", "/wˈɔːtɐ/"], ["/ˈdʒeɪs/", "IPA input"], ["bread", "/bɹˈɛd/"]],
  en_US: [["water", "/ˈwɔtɝ/"], ["/ˈdʒeɪs/", "IPA input"], ["bread", "/ˈbɹɛd/"]],
  eo: [["domo", "/domo/"], ["libro", "/libro/"], ["akvo", "/akvo/"]],
  es_ES: [["casa", "/kasa/"], ["agua", "/aɣwa/"], ["libro", "/liβɾo/"]],
  es_MX: [["casa", "/kasa/"], ["agua", "/aɣwa/"], ["libro", "/liβɾo/"]],
  fa: [["آب", "/ɒːb/"], ["کتاب", "/ketɒːb/"], ["خورشید", "/xoɾʃiːd/"]],
  fi: [["talo", "/ˈtɑlo/"], ["kirja", "/ˈkirjɑ/"], ["vesi", "/ˈvesi/"]],
  fr_FR: [["maison", "/mɛzɔ̃/"], ["livre", "/livʁ/"], ["eau", "/o/"]],
  fr_QC: [["maison", "/mazõũ̯/"], ["livre", "/lɪv/"], ["eau", "/o/"]],
  is: [["hús", "/huːs/"], ["bók", "/pouːk/"], ["vatn", "/vahtn̥/"]],
  ja: [["本", "/hoɴ/"], ["水", "/sɯi/"], ["家", "/ie/"]],
  km: [["ផ្ទះ", "/pteah/"], ["សៀវភៅ", "/siəv pʰɨv/"], ["ទឹក", "/tɨk/"]],
  ko: [["집", "/t͡ɕip̚/"], ["책", "/t͡ɕʰɛ̝k̚/"], ["물", "/muɭ/"]],
  ma: [["rumah", "/rumah/"], ["buku", "/buku/"], ["air", "/air/"]],
  nb: [["hus", "/hʉːs/"], ["bok", "/buːk/"], ["vann", "/ʋɑn/"]],
  nl: [["huis", "/ˈhœys/"], ["boek", "/ˈbuːk/"], ["water", "/ˈʋaː.tər/"]],
  or: [["ଘର", "/ɡʱɔɾɔ/"], ["ପୁସ୍ତକ", "/pust̪ɔkɔ/"], ["ପାଣି", "/paːɳi/"]],
  pt_BR: [["casa", "/ˈka.zə/"], ["livro"], ["água", "/ˈa.gwə/"]],
  ro: [["casă"], ["carte", "/karte/"], ["apă", "/apə/"]],
  sv: [["hus", "/hʉːs/"], ["bok", "/buːk/"], ["vatten", "/vˈatːɛn/"]],
  sw: [["nyumba", "/ɲuᵐɓa/"], ["kitabu", "/kitaɓu/"], ["maji", "/maʄi/"]],
  tts: [["บ้าน", "/ba:n/"], ["หนังสือ", "/naŋ.sʉ:/"], ["น้ำ", "/na:m/"]],
  vi_C: [["nhà", "/ɲa˦˨/"], ["sách", "/ʂak˦˥/"], ["nước", "/nɯək˦˥/"]],
  vi_N: [["nhà", "/ɲa˧˨/"], ["sách", "/sɛk˦˥/"], ["nước", "/nɯək˦˥/"]],
  vi_S: [["nhà", "/ɲa˧˨/"], ["sách", "/ʂat˦˥/"], ["nước", "/nɯək˦˥/"]],
  yue: [["屋", "/ŋʊk˥/"], ["書", "/sy:˥/"], ["水", "/sɵy˧˥/"]],
  zh_hans: [["房子", "/fɑŋ˧˥ tsɯ˧/"], ["书", "/ʂu˥˥/"], ["水", "/ʂweɪ˨˩˦/"]],
  zh_hant: [["房子", "/fɑŋ˧˥ tsɯ˧/"], ["書", "/ʂu˥˥/"], ["水", "/ʂweɪ˨˩˦/"]],
};

// BCP 47 tags for the language of result words. Most codes are already valid,
// so only the variants that differ are listed here.
export const LANGUAGE_TAGS: Record<string, string> = {
  en_UK: "en-GB",
  en_US: "en-US",
  es_ES: "es-ES",
  es_MX: "es-MX",
  fr_FR: "fr-FR",
  fr_QC: "fr-CA",
  ma: "ms",
  pt_BR: "pt-BR",
  vi_C: "vi",
  vi_N: "vi",
  vi_S: "vi",
  zh_hans: "zh-Hans",
  zh_hant: "zh-Hant",
};

// The bundled speech model was trained on English only, so voice search is
// offered just for the English dictionaries.
export const ASR_LANGUAGES = new Set(["en_US", "en_UK"]);

export function getLanguageExamples(
  language: string,
): readonly LanguageExample[] {
  return LANGUAGE_EXAMPLES[language] ?? LANGUAGE_EXAMPLES[DEFAULT_LANGUAGE];
}

export function getLanguageTag(language: string): string {
  return LANGUAGE_TAGS[language] ?? language;
}

export function getLanguageName(language: string): string {
  return LANGUAGES.find((item) => item.code === language)?.name ?? language;
}

export function isIpaQuery(query: string): boolean {
  return (
    /^[\/[⟨／［（]/.test(query) ||
    /[\u0250-\u02AF\u02B0-\u02FF\u1D00-\u1DBF\u0300-\u036F]/.test(query) ||
    /[æðħŋβθχ]/.test(query)
  );
}
