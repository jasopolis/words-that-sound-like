"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { DictionaryEntry } from "./utils/dictionary";
import { parseDictionaryLine, splitIpaVariants } from "./utils/dictionary";
import { calculateSimilarity } from "./utils/phonetic";
import {
  describeAsrError,
  getRecognizer,
  type ModelLoadProgress,
} from "./utils/asr/recognizer";
import { startMicRecording, type MicRecording } from "./utils/asr/recorder";
import { isTranscribeSupported, transcriptionToQuery } from "./utils/asr/query";
import { getWiktionaryUrl } from "./utils/wiktionary";

// Recording cap: a single word is the target use case, and shorter clips
// decode faster on-device. The model itself was trained on clips up to ~12 s,
// so 10 s stays well inside its window.
const MAX_RECORD_SECONDS = 10;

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
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  // Lifecycle of the on-device model: "unavailable" (first load) shows an
  // "Enable local dictation" button; clicking it lazy-loads the ~86 MB
  // model with progress; "ready" switches to the actual record button.
  const [asrModelState, setAsrModelState] = useState<
    "unavailable" | "loading" | "ready"
  >("unavailable");
  const [asrProgress, setAsrProgress] = useState<{
    percent: number | null;
    loadedBytes: number;
    totalBytes: number;
  } | null>(null);
  const progressKeyRef = useRef<number | null>(null);
  // Separate from `status`: the dictionary loader clears its own status on a
  // timer, and that must not blank the ASR progress line.
  const [asrStatus, setAsrStatus] = useState("");
  const recordingRef = useRef<MicRecording | null>(null);
  const hasSyncedFromUrlRef = useRef(false);
  const prevLanguageRef = useRef<string | null>(null);
  const initialQueryRef = useRef<string | null>(null);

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
      setResults([]); // Clear previous results
      setAllResults([]); // Clear all results
      setLoading(false);
      setHasSearched(false);
    }

    prevLanguageRef.current = language;
  }, [language]);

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

  const handleSearch = () => {
    setSearchQuery(inputValue); // Update searchQuery (which will update URL) and perform search
    performSearch(inputValue);
  };

  // Byte-accurate progress for the (relatively large) model download,
  // throttled to one update per percent point so chunks don't spam renders.
  const reportModelProgress = useCallback((p: ModelLoadProgress) => {
    const percent =
      p.totalBytes > 0
        ? Math.min(100, Math.floor((p.loadedBytes / p.totalBytes) * 100))
        : null;
    const key = percent ?? Math.floor(p.loadedBytes / 5e6);
    if (progressKeyRef.current === key) return;
    progressKeyRef.current = key;
    setAsrProgress({
      percent,
      loadedBytes: p.loadedBytes,
      totalBytes: p.totalBytes,
    });
    const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
    const sizeText =
      p.totalBytes > 0
        ? ` (${mb(p.loadedBytes)} / ${mb(p.totalBytes)})`
        : ` (${mb(p.loadedBytes)})`;
    setAsrStatus(
      p.phase === "initializing"
        ? "Initializing speech model..."
        : `Downloading speech model...${percent !== null ? ` ${percent}%` : ""}${sizeText}`,
    );
  }, []);

  // Stop → transcribe on-device → search with the resulting IPA. Shared by
  // the user clicking stop and by the recording duration cap firing.
  const finishRecording = useCallback(
    async (recording: MicRecording | null) => {
      if (!recording) return;
      try {
        setIsTranscribing(true);
        setError("");
        const samples = await recording.stop();
        const recognizer = await getRecognizer(reportModelProgress);
        setAsrStatus("Transcribing...");
        const result = await recognizer.transcribe(samples, {
          maxTokensPerSecond: 20,
          onToken: (partial) => setAsrStatus(`Transcribing... ${partial}`),
        });
        const query = transcriptionToQuery(result.ipa);
        if (!query) {
          setAsrStatus("");
          setError(
            "No speech detected in the recording. Try again, a little louder.",
          );
          return;
        }
        setInputValue(query);
        setSearchQuery(query); // Update searchQuery (which will update URL)
        performSearch(query);
        setAsrStatus(`Heard: ${query}`);
        setTimeout(() => setAsrStatus(""), 3000);
      } catch (err) {
        console.error(err);
        setAsrStatus("");
        setError(describeAsrError(err));
      } finally {
        setIsTranscribing(false);
      }
    },
    [performSearch, reportModelProgress],
  );

  // The mic button is a small state machine: first click enables on-device
  // dictation (lazy model load with progress), later clicks record snippets
  // that are transcribed locally instead of typing a query.
  const handleMicClick = useCallback(async () => {
    // Recording → stop, transcribe on-device and search with the IPA.
    if (isRecording) {
      const recording = recordingRef.current;
      recordingRef.current = null;
      setIsRecording(false);
      await finishRecording(recording);
      return;
    }

    // First use → lazy-load the model before any recording can happen.
    if (asrModelState !== "ready") {
      try {
        setError("");
        setAsrModelState("loading");
        progressKeyRef.current = null;
        setAsrStatus("Downloading speech model...");
        await getRecognizer(reportModelProgress);
        setAsrModelState("ready");
        setAsrProgress(null);
        setAsrStatus("Dictation ready — click the mic to record");
        setTimeout(() => setAsrStatus(""), 4000);
      } catch (err) {
        console.error(err);
        setAsrModelState("unavailable");
        setAsrProgress(null);
        setAsrStatus("");
        setError(describeAsrError(err));
      }
      return;
    }

    // Model ready → record.
    try {
      setError("");
      recordingRef.current = await startMicRecording(
        MAX_RECORD_SECONDS,
        () => {
          // The duration cap ended the capture; finish it exactly like a
          // user stop so the snippet still gets transcribed.
          const recording = recordingRef.current;
          recordingRef.current = null;
          setIsRecording(false);
          void finishRecording(recording);
        },
      );
      setIsRecording(true);
      setAsrStatus(
        `Recording... click again to stop (up to ${MAX_RECORD_SECONDS} s)`,
      );
    } catch (err) {
      console.error(err);
      setError(describeAsrError(err));
    }
  }, [isRecording, asrModelState, finishRecording, reportModelProgress]);

  // Abandon any in-flight recording when the language (and with it the mic
  // button) changes.
  useEffect(() => {
    return () => {
      recordingRef.current?.cancel();
      recordingRef.current = null;
      setIsRecording(false);
      setAsrStatus("");
    };
  }, [language]);

  const micLabel = isRecording
    ? "Stop recording and transcribe"
    : asrModelState === "loading"
      ? "Loading speech model..."
      : asrModelState === "ready"
        ? "Record spoken English and search by its pronunciation"
        : "Enable local dictation";

  return (
    <div className="min-h-screen flex flex-col">
      <div className="w-full max-w-6xl mx-auto px-8 py-12 md:py-24 flex-1">
        {/* Header */}
        <header className="mb-8">
          <h1 className="text-2xl md:text-3xl font-light mb-2 text-white/60">
            Words that sound like...
          </h1>
          <p className="text-lg font-light text-white">
            Find words that sound like a given word!
          </p>
        </header>

        {/* Language selector */}
        <nav className="mb-6">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={loading}
            className="bg-transparent text-white px-4 py-2 border border-gray-400 rounded hover:border-white focus:outline-none focus:border-white focus:ring-1 focus:ring-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-primary">
                {lang.name}
              </option>
            ))}
          </select>
        </nav>

        {/* Search bar */}
        <div className="mb-8">
          <div className="flex gap-2 mb-3">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              placeholder="Enter a word or IPA notation..."
              disabled={loading}
              className="flex-1 bg-transparent border border-gray-400 rounded text-white px-4 py-2 focus:outline-none focus:border-white focus:ring-1 focus:ring-white disabled:opacity-50 placeholder-gray-400 transition-colors"
            />
            {isTranscribeSupported(language) && (
              <button
                onClick={handleMicClick}
                disabled={loading || isTranscribing || asrModelState === "loading"}
                aria-label={micLabel}
                aria-describedby={
                  asrModelState !== "ready" ? "mic-tooltip" : undefined
                }
                className={`group relative px-3 py-2 border rounded focus:outline-none focus:ring-1 focus:ring-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center ${
                  isRecording
                    ? "bg-transparent border-red-400/60 text-red-400 hover:text-white hover:border-white"
                    : asrModelState === "ready"
                      ? "bg-white border-white text-primary hover:bg-gray-200"
                      : "bg-transparent border-gray-400 text-gray-400 hover:text-white hover:border-white"
                }`}
              >
                {isRecording ? (
                  <span
                    className="w-2.5 h-2.5 bg-red-500 rounded-sm animate-pulse"
                    aria-hidden="true"
                  ></span>
                ) : asrModelState === "loading" ? (
                  <span
                    className="inline-block w-4 h-4 border-2 border-gray-400 border-t-white rounded-full animate-spin"
                    aria-hidden="true"
                  ></span>
                ) : asrModelState === "ready" ? (
                  // Solid mic: dictation is enabled and recording is armed.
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
                  // Outline mic with a small down arrow in the corner: this
                  // button downloads the on-device model before recording.
                  // The mic glyph is scaled down and nudged up-left so the
                  // arrow gets its own corner — the two marks never touch.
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
                    <g
                      data-testid="mic-glyph"
                      transform="translate(1.2 2) scale(0.8)"
                    >
                      <path
                        d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"
                      />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" x2="12" y1="19" y2="22" />
                    </g>
                    <g data-testid="download-arrow">
                      <path d="M20.5 13.6v4.8" />
                      <path d="M18.3 16.2l2.2 2.2 2.2-2.2" />
                    </g>
                  </svg>
                )}
                {asrModelState !== "ready" && (
                  <span
                    id="mic-tooltip"
                    role="tooltip"
                    className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 w-max max-w-[70vw] -translate-x-1/2 text-center rounded bg-white px-2 py-1 text-sm text-primary opacity-0 shadow transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    {micLabel}
                  </span>
                )}
              </button>
            )}
            <button
              onClick={handleSearch}
              disabled={loading}
              className="px-4 md:px-3 py-2 bg-transparent border border-gray-400 rounded text-gray-400 hover:text-white hover:border-white focus:outline-none focus:ring-1 focus:ring-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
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

          {status && <p className="text-gray-400 text-sm mb-2">{status}</p>}
          {asrStatus && (
            <p className="text-gray-400 text-sm mb-2">{asrStatus}</p>
          )}
          {isTranscribeSupported(language) && asrModelState === "loading" && (
            <div
              className="w-full max-w-xs h-1 mb-2 bg-gray-400/20 rounded-full overflow-hidden"
              role="progressbar"
              aria-label="Speech model download progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={asrProgress?.percent ?? undefined}
            >
              <div
                className={`h-full bg-white rounded-full ${
                  asrProgress?.percent == null
                    ? "w-full animate-pulse"
                    : "transition-[width] duration-200"
                }`}
                style={
                  asrProgress?.percent == null
                    ? undefined
                    : { width: `${asrProgress.percent}%` }
                }
              ></div>
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-gray-400 text-sm">Try:</span>
            {(LANGUAGE_EXAMPLES[language] || LANGUAGE_EXAMPLES["en_US"]).map(
              (example) => (
                <button
                  key={example}
                  onClick={() => {
                    setInputValue(example);
                    setSearchQuery(example); // Update searchQuery (which will update URL)
                    performSearch(example);
                  }}
                  disabled={loading}
                  className="px-3 py-1 bg-gray-400/10 border border-gray-400/30 rounded-full text-sm text-gray-300 hover:text-white hover:border-gray-400 hover:bg-gray-400/20 focus:outline-none focus:ring-1 focus:ring-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-mono"
                >
                  {example}
                </button>
              ),
            )}
          </div>
        </div>

        {/* Error message */}
        {error && (
          <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 text-red-300 rounded">
            {error}
          </div>
        )}

        {/* Loading state */}
        {loading && (
          <div className="text-center py-16">
            <div className="inline-block w-12 h-12 border-4 border-gray-400 border-t-white rounded-full animate-spin mb-4 opacity-30"></div>
            <p className="text-gray-400">Searching...</p>
          </div>
        )}

        {/* Results */}
        {results.length > 0 && (
          <article className="w-full">
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-400/30">
              <h2 className="text-xl text-white/60">
                Results for{" "}
                <span className="font-mono text-white/90">
                  {results[0].queryIPA}
                </span>
              </h2>
              <span className="px-3 py-1 bg-gray-400/20 text-gray-400 text-sm text-center rounded-full">
                {allResults.length.toLocaleString()} matches
              </span>
            </div>

            <div className="space-y-2">
              {results.map((result, idx) => (
                <div
                  key={idx}
                  className="flex justify-between items-center p-4 hover:bg-white/5 rounded transition-colors"
                >
                  <div className="flex-1">
                    <div className="text-lg mb-1 text-white/90">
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
                              className="underline decoration-white/20 hover:decoration-white/70 hover:text-white transition-colors"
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
                    <div className="font-mono text-sm text-white/70">
                      {result.ipa}
                    </div>
                  </div>
                  <span className="px-3 py-1 bg-gray-400/20 text-gray-400 text-sm rounded-full">
                    {result.similarity}%
                  </span>
                </div>
              ))}
            </div>

            {/* Show more / Show all buttons */}
            {results.length < allResults.length && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  onClick={handleShowMore}
                  className="px-6 py-2 bg-transparent border border-gray-400 rounded text-gray-400 hover:text-white hover:border-white focus:outline-none focus:ring-1 focus:ring-white transition-colors"
                >
                  Show more
                </button>
                <button
                  onClick={handleShowAll}
                  className="px-6 py-2 bg-transparent border border-gray-400 rounded text-gray-400 hover:text-white hover:border-white focus:outline-none focus:ring-1 focus:ring-white transition-colors"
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
            <div className="text-center py-16">
              <p className="text-gray-400 text-lg">
                No similar words found. Try a different query.
              </p>
            </div>
          )}
      </div>

      {/* Footer */}
      <footer className="w-full flex gap-2 justify-center items-center text-center py-4 text-base text-white/80">
        <p>
          See on{" "}
          <a
            href="https://github.com/jasopolis/words-that-sound-like"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-white transition-colors"
          >
            GitHub
          </a>
        </p>
        <p> {"|"}</p>
        <p>
          Data from{" "}
          <a
            href="https://github.com/open-dict-data/ipa-dict"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-white transition-colors"
          >
            open-dict-data/ipa-dict
          </a>
        </p>
      </footer>
    </div>
  );
}

export default function PhoneticWordFinder() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="text-center">
            <div className="inline-block w-12 h-12 border-4 border-gray-400 border-t-white rounded-full animate-spin mb-4 opacity-30"></div>
            <p className="text-gray-400">Loading...</p>
          </div>
        </div>
      }
    >
      <PhoneticWordFinderContent />
    </Suspense>
  );
}
