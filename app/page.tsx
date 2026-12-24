"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { DictionaryEntry } from "./utils/dictionary";
import { parseDictionaryLine, splitIpaVariants } from "./utils/dictionary";
import { calculateSimilarity } from "./utils/phonetic";
import { getWiktionaryUrl } from "./utils/wiktionary";
import { useSpeechToIpa } from "./utils/asr";

// Language options
const LANGUAGES = [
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
  { code: "pl", name: "Polish" },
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

// Language-specific examples
const LANGUAGE_EXAMPLES: Record<string, string[]> = {
  ar: ["كتاب", "ماء", "شمس"],
  de: ["Haus", "Buch", "Wasser"],
  en_UK: ["water", "/'dʒeɪs/", "bread"],
  en_US: ["water", "/'dʒeɪs/", "bread"],
  eo: ["domo", "libro", "akvo"],
  es_ES: ["casa", "agua", "libro"],
  es_MX: ["casa", "agua", "libro"],
  fa: ["آب", "کتاب", "خورشید"],
  fi: ["talo", "kirja", "vesi"],
  fr_FR: ["maison", "livre", "eau"],
  fr_QC: ["maison", "livre", "eau"],
  is: ["hús", "bók", "vatn"],
  ja: ["本", "水", "家"],
  km: ["ផ្ទះ", "សៀវភៅ", "ទឹក"],
  ko: ["집", "책", "물"],
  ma: ["rumah", "buku", "air"],
  nb: ["hus", "bok", "vann"],
  nl: ["huis", "boek", "water"],
  or: ["ଘର", "ପୁସ୍ତକ", "ପାଣି"],
  pl: ["dom", "książka", "woda"],
  pt_BR: ["casa", "livro", "água"],
  ro: ["casă", "carte", "apă"],
  sv: ["hus", "bok", "vatten"],
  sw: ["nyumba", "kitabu", "maji"],
  tts: ["บ้าน", "หนังสือ", "น้ำ"],
  vi_C: ["nhà", "sách", "nước"],
  vi_N: ["nhà", "sách", "nước"],
  vi_S: ["nhà", "sách", "nước"],
  yue: ["屋", "書", "水"],
  zh_hans: ["房子", "书", "水"],
  zh_hant: ["房子", "書", "水"],
};

// BCP 47 tags for the language of result words. Most codes are already valid,
// so only the variants that differ are listed here.
const LANGUAGE_TAGS: Record<string, string> = {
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
const ASR_LANGUAGES = new Set(["en_US", "en_UK"]);

type SearchResult = {
  word: string;
  ipa: string;
  similarity: number;
  queryIPA: string;
};

function PhoneticWordFinderContent() {
  const searchParams = useSearchParams();
  const [language, setLanguage] = useState("en_US");
  const [dictionary, setDictionary] = useState<DictionaryEntry[] | null>(null);
  const [searchQuery, setSearchQuery] = useState(""); // The actual query used for search (synced with URL)
  const [inputValue, setInputValue] = useState(""); // The input field value (not synced with URL)
  const [results, setResults] = useState<SearchResult[]>([]);
  const [allResults, setAllResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [isInitialized, setIsInitialized] = useState(false);
  const [hasPerformedInitialSearch, setHasPerformedInitialSearch] =
    useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const hasSyncedFromUrlRef = useRef(false);
  const prevLanguageRef = useRef<string | null>(null);
  const initialQueryRef = useRef<string | null>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingResultsFocusRef = useRef(false);

  const languageTag = LANGUAGE_TAGS[language] ?? language;
  const asrEnabled = ASR_LANGUAGES.has(language);

  const INITIAL_ITEMS = 50;
  const ITEMS_PER_LOAD = 50;
  const MAX_RESULTS = 1000;

  // Initialize from query params (only once)
  useEffect(() => {
    if (hasSyncedFromUrlRef.current) return;

    const q = searchParams.get("q");
    const lang = searchParams.get("lang");

    if (lang) {
      setLanguage(lang);
    }
    if (q) {
      setSearchQuery(q);
      setInputValue(q);
      initialQueryRef.current = q; // Store initial query for one-time search
    }

    setIsInitialized(true);
    // Mark initial search as performed if there's no query, to prevent auto-search on typing
    if (!q || !q.trim()) {
      setHasPerformedInitialSearch(true);
    }
    hasSyncedFromUrlRef.current = true;
  }, [searchParams]);

  // Perform search
  const performSearch = useCallback(
    (query: string) => {
      if (!query.trim()) {
        setError("Please enter a word or IPA notation");
        return;
      }

      if (!dictionary || dictionary.length === 0) {
        setError("Dictionary not loaded. Please wait.");
        return;
      }

      setError("");
      setResults([]); // Clear previous results
      setAllResults([]); // Clear all results
      setLoading(true);
      setHasSearched(true);

      setTimeout(() => {
        let queryIpas: string[] = [];
        let queryIPADisplay = query;

        const isIPAInput =
          /^[\/\[]/.test(query) || /[ɑæɔəɛɪʊʌɜθðʃʒŋɹ]/.test(query);

        if (!isIPAInput) {
          const found = dictionary.find(
            (item: DictionaryEntry) =>
              item.word.toLowerCase() === query.toLowerCase(),
          );
          if (found) {
            queryIpas = found.ipas;
            queryIPADisplay = found.ipas.join(", ");
          } else {
            setError(
              `Could not find pronunciation for "${query}". Try IPA notation.`,
            );
            setLoading(false);
            return;
          }
        } else {
          // If the user pastes multiple IPA variants, support comma-separated input.
          queryIpas = splitIpaVariants(query);
          queryIPADisplay = queryIpas.join(", ");
        }

        const searchResults = dictionary
          .map((item: DictionaryEntry) => {
            let bestSimilarity = -Infinity;
            let bestItemIPA = item.ipas[0] || "";

            for (const qIpa of queryIpas) {
              for (const itemIpa of item.ipas) {
                const similarity = calculateSimilarity(qIpa, itemIpa);
                if (similarity > bestSimilarity) {
                  bestSimilarity = similarity;
                  bestItemIPA = itemIpa;
                }
              }
            }

            return {
              word: item.word,
              ipa: bestItemIPA,
              similarity: Math.max(0, bestSimilarity),
              queryIPA: queryIPADisplay,
            };
          })
          .filter((item: SearchResult) => item.similarity > 30)
          .sort(
            (a: SearchResult, b: SearchResult) => b.similarity - a.similarity,
          )
          .slice(0, MAX_RESULTS);

        setAllResults(searchResults);

        // Set initial results
        const initialResults = searchResults.slice(0, INITIAL_ITEMS);
        setResults(initialResults);
        setLoading(false);
      }, 100);
    },
    [dictionary],
  );

  // Voice input: one spoken word -> IPA -> the existing phonetic search.
  const {
    status: asrStatus,
    modelState: asrModelState,
    error: asrError,
    busy: asrBusy,
    recording: asrRecording,
    start: startListening,
    stop: stopListening,
  } = useSpeechToIpa((ipa) => {
    // A transcription can land after the user switched dictionaries; only
    // apply it while an English one is still selected.
    if (!ipa || !asrEnabled) return;
    const query = `/${ipa}/`;
    setInputValue(query);
    setSearchQuery(query);
    performSearch(query);
  });

  // Update URL when state changes (but not during initialization)
  useEffect(() => {
    if (!hasSyncedFromUrlRef.current) return;

    const currentParams = new URLSearchParams(window.location.search);
    const currentQ = currentParams.get("q") || "";
    const currentLang = currentParams.get("lang") || "en_US";

    // Only update if something actually changed from what's in the URL
    if (searchQuery === currentQ && language === currentLang) return;

    const params = new URLSearchParams();
    if (searchQuery) {
      params.set("q", searchQuery);
    }
    if (language && language !== "en_US") {
      params.set("lang", language);
    } else if (language === "en_US" && currentLang !== "en_US") {
      // If switching back to default, remove lang param
      if (searchQuery) {
        params.set("q", searchQuery);
      }
    }

    const newUrl = params.toString()
      ? `${window.location.pathname}?${params.toString()}`
      : window.location.pathname;

    // Only update if URL actually changed
    const currentUrl =
      window.location.pathname + (window.location.search || "");
    if (newUrl !== currentUrl) {
      window.history.replaceState({}, "", newUrl);
    }
  }, [searchQuery, language]);

  // Load dictionary
  useEffect(() => {
    const loadDictionary = async () => {
      setLoading(true);
      setStatus("Loading pronunciation dictionary...");
      setError("");

      try {
        const url = `https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/${language}.txt`;
        const response = await fetch(url);

        if (!response.ok) throw new Error("Failed to load dictionary");

        const text = await response.text();
        const lines = text.split("\n").filter((line) => line.trim());

        const dict = lines
          .map(parseDictionaryLine)
          .filter((item): item is DictionaryEntry => Boolean(item));

        setDictionary(dict);
        setStatus(`Loaded ${dict.length.toLocaleString()} words`);
        setTimeout(() => setStatus(""), 3000);
      } catch (err) {
        console.error(err);
        setError(
          "Unable to load pronunciation dictionary. Please check your connection.",
        );
      } finally {
        setLoading(false);
      }
    };

    loadDictionary();
  }, [language]);

  // Perform search when dictionary loads and we have a query from URL (only once on initial load)
  useEffect(() => {
    if (
      !isInitialized ||
      !dictionary ||
      dictionary.length === 0 ||
      hasPerformedInitialSearch
    )
      return;

    // Use initialQueryRef which was set from URL during initialization (won't change on typing)
    const initialQuery = initialQueryRef.current;
    if (initialQuery && initialQuery.trim()) {
      performSearch(initialQuery);
      setHasPerformedInitialSearch(true);
    } else {
      // If no query in URL, mark as performed to prevent auto-search on typing
      setHasPerformedInitialSearch(true);
    }
  }, [dictionary, isInitialized, hasPerformedInitialSearch, performSearch]);

  // Clear results/error when language changes (but don't auto-submit)
  useEffect(() => {
    // Skip on initial mount
    if (prevLanguageRef.current === null) {
      prevLanguageRef.current = language;
      return;
    }
    // Clear results and error
    if (prevLanguageRef.current !== language) {
      // Release the mic if voice search is no longer offered.
      if (!asrEnabled) stopListening();
      setResults([]); // Clear previous results
      setAllResults([]); // Clear all results
      setLoading(false);
      setHasSearched(false);
    }

    prevLanguageRef.current = language;
  }, [language, asrEnabled, stopListening]);

  const handleShowMore = () => {
    const nextCount = Math.min(
      results.length + ITEMS_PER_LOAD,
      allResults.length,
    );
    setResults(allResults.slice(0, nextCount));
  };

  const handleShowAll = () => {
    setResults(allResults);
  };

  // Shared by the form submit and the example buttons: update the field and
  // URL state, run the search, and focus the results once they land.
  const runSearch = (query: string) => {
    pendingResultsFocusRef.current = true;
    setInputValue(query);
    setSearchQuery(query);
    performSearch(query);
  };

  // After a user-initiated search, move focus to the results heading so
  // keyboard/screen-reader users land on the results instead of staying in
  // the search field (this also scrolls the results into view on mobile).
  useEffect(() => {
    if (loading || !pendingResultsFocusRef.current) return;
    pendingResultsFocusRef.current = false;
    if (results.length > 0) {
      resultsHeadingRef.current?.focus();
    }
  }, [loading, results]);

  return (
    <div className="min-h-dvh flex flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:m-3 focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:text-primary"
      >
        Skip to content
      </a>
      <main
        id="main"
        tabIndex={-1}
        className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-24 flex-1 focus:outline-none"
      >
        {/* Header */}
        <header className="mb-6 sm:mb-8">
          <h1 className="text-2xl md:text-3xl font-light mb-2 text-white/60">
            Words that sound like...
          </h1>
          <p className="text-lg font-light text-white">
            Find words that sound like a given word!
          </p>
        </header>

        {/* Language selector */}
        <div className="mb-6">
          <label htmlFor="language" className="sr-only">
            Dictionary language
          </label>
          <select
            id="language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={loading}
            className="w-full sm:w-auto max-w-full min-h-11 bg-transparent text-base text-white px-4 py-2 border border-gray-400 rounded hover:border-white focus:outline-none focus:border-white focus:ring-1 focus:ring-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-primary">
                {lang.name}
              </option>
            ))}
          </select>
        </div>

        {/* Search bar */}
        <form
          role="search"
          className="mb-8"
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(inputValue);
          }}
        >
          <div className="flex gap-2 mb-3">
            <label htmlFor="word-search" className="sr-only">
              Word or IPA to search
            </label>
            <input
              id="word-search"
              type="search"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={
                asrEnabled
                  ? "Enter word or IPA, or record a snippet (beta) ->"
                  : "Enter a word or IPA notation…"
              }
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              dir="auto"
              className="min-w-0 min-h-11 flex-1 bg-transparent border border-gray-400 rounded text-base text-white px-4 py-2 focus:outline-none focus:border-white focus:ring-1 focus:ring-white placeholder:text-white/60 transition-colors"
            />
            {asrEnabled && (
              <button
                type="button"
                onClick={() =>
                  asrRecording ? stopListening() : startListening()
                }
                disabled={asrBusy}
                aria-label={
                  asrRecording
                    ? "Stop recording"
                    : asrModelState === "ready"
                      ? "Search by voice"
                      : "Download speech model and start recording"
                }
                title="IPA speech-to-text (beta)"
                aria-pressed={asrRecording}
                className={`min-h-11 min-w-11 shrink-0 px-3 py-2 border rounded focus:outline-none focus:ring-1 focus:ring-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center ${
                  asrRecording
                    ? "border-red-700 bg-red-700 text-white hover:bg-red-600"
                    : "bg-transparent border-gray-400 text-white/80 hover:text-white hover:border-white"
                }`}
              >
                {asrRecording ? (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="w-5 h-5"
                    aria-hidden="true"
                  >
                    <rect x="7" y="7" width="10" height="10" rx="1" />
                  </svg>
                ) : asrStatus === "loading" ? (
                  <span
                    role="status"
                    aria-label="Loading speech model"
                    className="inline-block w-5 h-5 border-2 border-gray-400 border-t-white rounded-full animate-spin motion-reduce:animate-none"
                  />
                ) : asrModelState === "ready" ? (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-5 h-5"
                    aria-hidden="true"
                  >
                    <rect
                      x="9"
                      y="2"
                      width="6"
                      height="13"
                      rx="3"
                      fill="currentColor"
                      stroke="none"
                    />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" x2="12" y1="19" y2="22" />
                  </svg>
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-5 h-5"
                    aria-hidden="true"
                  >
                    <g transform="translate(1.2 2) scale(0.8)">
                      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" x2="12" y1="19" y2="22" />
                    </g>
                    <g>
                      <path d="M20.5 13.6v4.8" />
                      <path d="M18.3 16.2l2.2 2.2 2.2-2.2" />
                    </g>
                  </svg>
                )}
              </button>
            )}
            <button
              type="submit"
              disabled={loading}
              aria-label="Search"
              className="min-h-11 min-w-11 shrink-0 px-4 md:px-3 py-2 bg-transparent border border-gray-400 rounded text-white/80 hover:text-white hover:border-white focus:outline-none focus:ring-1 focus:ring-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-5 h-5"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span className="sr-only md:not-sr-only">Search</span>
            </button>
          </div>

          {status && (
            <p role="status" className="text-white/70 text-sm mb-2">
              {status}
            </p>
          )}

          {asrEnabled && (asrRecording || asrStatus === "transcribing") && (
            <p role="status" className="text-white/70 text-sm mb-2">
              {asrRecording ? "Listening… speak one word" : "Transcribing…"}
            </p>
          )}

          {asrEnabled && asrError && (
            <p role="alert" className="text-red-300 text-sm mb-2">
              {asrError}
            </p>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <span id="example-label" className="text-white/70 text-sm">
              Try:
            </span>
            <div
              role="group"
              aria-labelledby="example-label"
              className="flex flex-wrap gap-2"
            >
              {(LANGUAGE_EXAMPLES[language] || LANGUAGE_EXAMPLES["en_US"]).map(
                (example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => runSearch(example)}
                    disabled={loading}
                    lang={languageTag}
                    dir="auto"
                    className="inline-flex min-h-11 items-center px-3 py-1 bg-gray-400/10 border border-gray-400/30 rounded-full text-sm text-gray-300 hover:text-white hover:border-gray-400 hover:bg-gray-400/20 focus:outline-none focus:ring-1 focus:ring-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-mono"
                  >
                    {example}
                  </button>
                ),
              )}
            </div>
          </div>
        </form>

        {/* Error message */}
        {error && (
          <div
            role="alert"
            className="mb-6 p-4 bg-red-500/10 border border-red-500/30 text-red-300 rounded"
          >
            {error}
          </div>
        )}

        {/* Loading state */}
        {loading && (
          <div role="status" className="text-center py-16">
            <div
              aria-hidden="true"
              className="inline-block w-12 h-12 border-4 border-gray-400 border-t-white rounded-full animate-spin motion-reduce:animate-none mb-4 opacity-30"
            ></div>
            <p className="text-white/70">
              {dictionary ? "Searching…" : "Loading dictionary…"}
            </p>
          </div>
        )}

        {/* Results */}
        {results.length > 0 && (
          <article aria-labelledby="results-heading">
            <div className="flex flex-wrap justify-between items-start gap-x-4 gap-y-2 mb-6 pb-4 border-b border-gray-400/30">
              <h2
                id="results-heading"
                ref={resultsHeadingRef}
                tabIndex={-1}
                className="text-xl text-white/60 focus:outline-none scroll-mt-6"
              >
                Results for{" "}
                <span className="font-mono text-white/90 break-words">
                  {results[0].queryIPA}
                </span>
              </h2>
              <span
                role="status"
                className="shrink-0 px-3 py-1 bg-gray-400/20 text-white/80 text-sm text-center rounded-full"
              >
                {allResults.length.toLocaleString()} matches
              </span>
            </div>

            <ul className="space-y-2" lang={languageTag}>
              {results.map((result) => (
                <li
                  key={`${result.word}-${result.ipa}`}
                  className="result-row relative flex items-center justify-between gap-3 p-4 hover:bg-white/5 focus-within:bg-white/5 rounded transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-lg mb-1 text-white/90 break-words"
                      dir="auto"
                    >
                      {(() => {
                        const wiktionaryUrl = getWiktionaryUrl(
                          result.word,
                          language,
                        );
                        if (wiktionaryUrl) {
                          return (
                            <a
                              href={wiktionaryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline decoration-white/20 hover:decoration-white/70 hover:text-white transition-colors after:absolute after:inset-0 after:rounded after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-white"
                              aria-label={`Open "${result.word}" on Wiktionary`}
                              title="Open on Wiktionary"
                            >
                              {result.word}
                            </a>
                          );
                        }
                        return <span>{result.word}</span>;
                      })()}
                    </div>
                    <div
                      className="font-mono text-sm text-white/70 break-words"
                      dir="auto"
                    >
                      {result.ipa}
                    </div>
                  </div>
                  <span className="shrink-0 px-3 py-1 bg-gray-400/20 text-white/80 text-sm rounded-full">
                    {result.similarity}%
                  </span>
                </li>
              ))}
            </ul>

            {/* Show more / Show all buttons */}
            {results.length < allResults.length && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleShowMore}
                  className="min-h-11 px-6 py-2 bg-transparent border border-gray-400 rounded text-white/80 hover:text-white hover:border-white focus:outline-none focus:ring-1 focus:ring-white transition-colors"
                >
                  Show more
                </button>
                <button
                  type="button"
                  onClick={handleShowAll}
                  className="min-h-11 px-6 py-2 bg-transparent border border-gray-400 rounded text-white/80 hover:text-white hover:border-white focus:outline-none focus:ring-1 focus:ring-white transition-colors"
                >
                  Show all ({allResults.length.toLocaleString()})
                </button>
              </div>
            )}
          </article>
        )}

        {/* No results */}
        {!loading &&
          results.length === 0 &&
          !error &&
          searchQuery &&
          hasSearched && (
            <div role="status" className="text-center py-16">
              <p className="text-white/70 text-lg">
                No similar words found. Try a different query.
              </p>
            </div>
          )}
      </main>

      {/* Footer */}
      <footer className="w-full flex flex-wrap justify-center items-center gap-x-2 gap-y-1 text-center text-base text-white/80 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p>
          See on{" "}
          <a
            href="https://github.com/jasopolis/words-that-sound-like"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block py-1 underline hover:text-white transition-colors"
          >
            GitHub
          </a>
        </p>
        <p aria-hidden="true">|</p>
        <p>
          Data from{" "}
          <a
            href="https://github.com/open-dict-data/ipa-dict"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block py-1 underline hover:text-white transition-colors"
          >
            open-dict-data/ipa-dict
          </a>
        </p>
        <p className="basis-full max-w-2xl px-4 pt-2 text-sm text-white/60">
          IPA speech-to-text runs locally via a custom model loaded the first
          time you click the button. Your recordings always stay on your device,
          and no tracking or other data is collected. The model is currently
          English-only, and may have limited accuracy on some types of words;
          model writeup is on the way, and feedback is always appreciated at{" "}
          <a
            href="mailto:wtsl-feedback@jsliu.dev"
            className="underline hover:text-white transition-colors"
          >
            wtsl-feedback@jsliu.dev
          </a>
          !
        </p>
      </footer>
    </div>
  );
}

export default function PhoneticWordFinder() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-dvh flex items-center justify-center"
          role="status"
        >
          <div className="text-center">
            <div
              aria-hidden="true"
              className="inline-block w-12 h-12 border-4 border-gray-400 border-t-white rounded-full animate-spin motion-reduce:animate-none mb-4 opacity-30"
            ></div>
            <p className="text-white/70">Loading...</p>
          </div>
        </div>
      }
    >
      <PhoneticWordFinderContent />
    </Suspense>
  );
}
