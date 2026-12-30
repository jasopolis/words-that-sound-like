"use client";

import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FeedbackMessages } from "./components/feedback-messages";
import { Hero } from "./components/hero";
import { HeroBackground } from "./components/hero-background";
import { Spinner } from "./components/icons";
import { LanguageSelect } from "./components/language-select";
import { ResultsFeed } from "./components/results-feed";
import { ResultsRail } from "./components/results-rail";
import {
  SearchPill,
  type SearchPillCoreProps,
} from "./components/search-pill";
import { SiteFooter, SiteHeader } from "./components/site-chrome";
import {
  ASR_LANGUAGES,
  DEFAULT_LANGUAGE,
  getLanguageTag,
  isIpaQuery,
} from "./languages";
import { useSpeechToIpa } from "./utils/asr";
import type { DictionaryEntry } from "./utils/dictionary";
import { parseDictionaryLine, splitIpaVariants } from "./utils/dictionary";
import {
  prepareDictionary,
  search,
  type PreparedEntry,
} from "./utils/phonetic";
import {
  categorizeResults,
  DEFAULT_LIMITS,
  getInitialLimits,
  getVisibleGroups,
  ROW_STEP,
  type ActiveBand,
  type BandLimits,
  type SearchResult,
} from "./utils/results";

function PhoneticWordFinderContent() {
  const searchParams = useSearchParams();
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);
  const [dictionary, setDictionary] = useState<PreparedEntry[] | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [queryIpa, setQueryIpa] = useState("");
  const [allResults, setAllResults] = useState<SearchResult[]>([]);
  const [activeBand, setActiveBand] = useState<ActiveBand>("all");
  const [bandLimits, setBandLimits] = useState<BandLimits>({
    ...DEFAULT_LIMITS,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const [hasPerformedInitialSearch, setHasPerformedInitialSearch] =
    useState(false);
  const hasSyncedFromUrlRef = useRef(false);
  const initialQueryRef = useRef<string | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingResultsFocusRef = useRef(false);

  const asrEnabled = ASR_LANGUAGES.has(language);
  const languageTag = getLanguageTag(language);

  // Read the initial ?q=&lang= once.
  useEffect(() => {
    if (hasSyncedFromUrlRef.current) return;
    hasSyncedFromUrlRef.current = true;

    const q = searchParams.get("q")?.trim() ?? "";
    const lang = searchParams.get("lang");
    if (lang) setLanguage(lang);
    if (q) {
      setSearchQuery(q);
      setInputValue(q);
      initialQueryRef.current = q;
    } else {
      setHasPerformedInitialSearch(true);
    }
    setIsInitialized(true);
  }, [searchParams]);

  const performSearch = useCallback(
    (rawQuery: string) => {
      const query = rawQuery.trim();
      if (!query) {
        setError("Please enter a word or IPA notation");
        return;
      }
      if (!dictionary || dictionary.length === 0) {
        setError("Dictionary not loaded. Please wait.");
        return;
      }

      setError("");
      setAllResults([]);
      setQueryIpa("");
      setLoading(true);
      setHasSearched(true);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);

      searchTimerRef.current = setTimeout(() => {
        searchTimerRef.current = null;
        let queryIpas: string[];
        let displayIpa: string;

        if (!isIpaQuery(query)) {
          const found = dictionary.find(
            (item: DictionaryEntry) =>
              item.word.toLowerCase() === query.toLowerCase(),
          );
          if (!found) {
            setError(
              `Could not find pronunciation for "${query}". Try IPA notation.`,
            );
            setLoading(false);
            return;
          }
          queryIpas = found.ipas;
          displayIpa = found.ipas.join(", ");
        } else {
          queryIpas = splitIpaVariants(query);
          displayIpa = queryIpas.join(", ");
        }

        // search() returns chance-calibrated scores (0% = sounds unrelated,
        // 100% = identical); ranking and the relevance cutoff use the raw
        // score inside search().
        const searchResults: SearchResult[] = search(
          dictionary,
          queryIpas,
        ).map((item) => ({
          word: item.word,
          ipa: item.ipa,
          similarity: item.score,
        }));

        setAllResults(searchResults);
        setQueryIpa(displayIpa);
        setActiveBand("all");
        setBandLimits(getInitialLimits(searchResults));
        setLoading(false);
      }, 100);
    },
    [dictionary],
  );

  useEffect(
    () => () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    },
    [],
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

  // Update URL when state changes (but not before initialization).
  useEffect(() => {
    if (!isInitialized) return;

    const currentParams = new URLSearchParams(window.location.search);
    const currentQ = currentParams.get("q") || "";
    const currentLang = currentParams.get("lang") || "en_US";
    if (searchQuery === currentQ && language === currentLang) return;

    const params = new URLSearchParams();
    if (searchQuery) params.set("q", searchQuery);
    if (language && language !== "en_US") params.set("lang", language);
    const newUrl = params.toString()
      ? `${window.location.pathname}?${params.toString()}`
      : window.location.pathname;
    const currentUrl =
      window.location.pathname + (window.location.search || "");
    if (newUrl !== currentUrl) {
      window.history.replaceState({}, "", newUrl);
    }
  }, [searchQuery, language, isInitialized]);

  // Load the dictionary for the selected language.
  useEffect(() => {
    if (!isInitialized) return;
    let cancelled = false;

    const loadDictionary = async () => {
      setLoading(true);
      setDictionary(null);
      setError("");
      try {
        const url = `https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/${language}.txt`;
        const response = await fetch(url);
        if (!response.ok) throw new Error("Failed to load dictionary");

        const text = await response.text();
        if (cancelled) return;
        const entries = text
          .split("\n")
          .filter((line) => line.trim())
          .map(parseDictionaryLine)
          .filter((item): item is DictionaryEntry => Boolean(item));
        // Tokenize once here so each search only runs the scoring loop.
        setDictionary(prepareDictionary(entries));
      } catch (err) {
        if (cancelled) return;
        console.error(err);
        setError(
          "Unable to load pronunciation dictionary. Please check your connection.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadDictionary();
    return () => {
      cancelled = true;
    };
  }, [language, isInitialized]);

  // Run a query from the URL once the dictionary is ready.
  useEffect(() => {
    if (
      !isInitialized ||
      !dictionary ||
      dictionary.length === 0 ||
      hasPerformedInitialSearch
    ) {
      return;
    }

    const initialQuery = initialQueryRef.current;
    if (initialQuery) performSearch(initialQuery);
    setHasPerformedInitialSearch(true);
  }, [
    isInitialized,
    dictionary,
    hasPerformedInitialSearch,
    performSearch,
  ]);

  // After a user-initiated search, move focus to the results heading.
  useEffect(() => {
    if (loading || !pendingResultsFocusRef.current) return;
    pendingResultsFocusRef.current = false;
    if (allResults.length > 0) resultsHeadingRef.current?.focus();
  }, [loading, allResults]);

  const changeLanguage = (nextLanguage: string) => {
    if (nextLanguage === language) return;
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (!ASR_LANGUAGES.has(nextLanguage)) stopListening();
    setLanguage(nextLanguage);
    setDictionary(null);
    setAllResults([]);
    setQueryIpa("");
    setHasSearched(false);
    setLoading(true);
    setError("");
    setActiveBand("all");
    setBandLimits({ ...DEFAULT_LIMITS });
    setHasPerformedInitialSearch(true);
  };

  // Shared by the form submit and the example cards: update the fields, run
  // the search, and focus the results once they land.
  const runSearch = (rawQuery: string) => {
    const query = rawQuery.trim();
    pendingResultsFocusRef.current = true;
    setInputValue(query);
    setSearchQuery(query);
    performSearch(query);
  };

  const categorized = useMemo(() => categorizeResults(allResults), [allResults]);
  const visibleGroups = useMemo(
    () => getVisibleGroups(categorized.groups, activeBand, bandLimits),
    [categorized, activeBand, bandLimits],
  );
  const totalLabel =
    activeBand === "all"
      ? categorized.totalLabel
      : (categorized.groups.find((group) => group.band === activeBand)
          ?.countLabel ?? "0");
  const shownCount = visibleGroups.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );
  const remainingCount = visibleGroups.reduce(
    (sum, group) => sum + group.hiddenCount,
    0,
  );
  const showResults = hasSearched && !error;

  const selectBand = (band: ActiveBand) => {
    setActiveBand(band);
    if (band === "all") return;
    setBandLimits((prev) => {
      const current = prev[band];
      return current === Infinity || current >= ROW_STEP
        ? prev
        : { ...prev, [band]: ROW_STEP };
    });
  };

  const showMore = () => {
    setBandLimits((prev) => {
      const next = { ...prev };
      let remaining = ROW_STEP;
      for (const group of visibleGroups) {
        if (remaining === 0) break;
        if (group.hiddenCount === 0) continue;
        const added = Math.min(group.hiddenCount, remaining);
        next[group.band] += added;
        remaining -= added;
      }
      return next;
    });
  };

  const showAll = () => {
    setBandLimits({
      identical: Infinity,
      veryClose: Infinity,
      close: Infinity,
      looser: Infinity,
    });
  };

  const searchProps: SearchPillCoreProps = {
    value: inputValue,
    onChange: setInputValue,
    onSubmit: () => runSearch(inputValue),
    disabled: loading,
    asrEnabled,
    asrStatus,
    asrModelState,
    asrBusy,
    asrRecording,
    onMicToggle: () => (asrRecording ? stopListening() : startListening()),
  };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      {!showResults && <HeroBackground />}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2.5 focus:text-[15px] focus:text-ink focus:outline-2 focus:outline-offset-2 focus:outline-white"
      >
        Skip to content
      </a>
      <SiteHeader />

      <main
        id="main"
        tabIndex={-1}
        className="relative z-10 mx-auto w-full max-w-[1120px] flex-1 px-[18px] focus:outline-none sm:px-7"
      >
        {showResults && (
          <h1 className="sr-only">Words that sound like...</h1>
        )}

        {showResults ? (
          <div className="flex flex-wrap items-center gap-2.5 pt-4 sm:pt-[18px]">
            <SearchPill
              id="results-search"
              variant="compact"
              {...searchProps}
            />
            <LanguageSelect
              id="results-language"
              variant="pill"
              value={language}
              onChange={changeLanguage}
              disabled={loading}
            />
          </div>
        ) : (
          <Hero
            language={language}
            loading={loading}
            dictionaryCount={dictionary ? dictionary.length : null}
            onLanguageChange={changeLanguage}
            onExampleClick={runSearch}
            searchProps={searchProps}
          />
        )}

        <FeedbackMessages
          error={error}
          asrError={asrEnabled ? asrError : ""}
          asrStatus={asrEnabled ? asrStatus : "idle"}
        />

        {showResults && loading && (
          <div
            role="status"
            className="flex items-center justify-center gap-3 py-16 text-fg-2 sm:py-[72px]"
          >
            <Spinner className="h-[26px] w-[26px] border-[3px]" />
            <span>Searching…</span>
          </div>
        )}

        {showResults && !loading && allResults.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-y-2 rail:mt-5 rail:grid-cols-[276px_minmax(0,1fr)] rail:items-start rail:gap-x-14 rail:gap-y-0">
            <ResultsRail
              query={searchQuery}
              queryIpa={queryIpa}
              categorized={categorized}
              activeBand={activeBand}
              headingRef={resultsHeadingRef}
              onBandChange={selectBand}
            />
            <ResultsFeed
              language={language}
              languageTag={languageTag}
              visibleGroups={visibleGroups}
              totalLabel={totalLabel}
              shownCount={shownCount}
              remainingCount={remainingCount}
              onShowMore={showMore}
              onShowAll={showAll}
            />
          </div>
        )}

        {showResults && !loading && allResults.length === 0 && (
          <div role="status" className="py-16 text-center">
            <p className="text-lg text-fg-2">
              No similar words found. Try a different query.
            </p>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}

export default function PhoneticWordFinder() {
  return (
    <Suspense
      fallback={
        <div
          className="flex min-h-dvh items-center justify-center"
          role="status"
        >
          <div className="text-center">
            <Spinner className="mx-auto mb-4 h-12 w-12 border-4" />
            <p className="text-fg-2">Loading...</p>
          </div>
        </div>
      }
    >
      <PhoneticWordFinderContent />
    </Suspense>
  );
}
