import {
  getLanguageExamples,
  getLanguageTag,
  isIpaQuery
} from "../languages";
import { LanguageSelect } from "./language-select";
import { SearchPill, type SearchPillCoreProps } from "./search-pill";

type HeroProps = {
  language: string;
  loading: boolean;
  dictionaryCount: number | null;
  onLanguageChange: (language: string) => void;
  onExampleClick: (query: string) => void;
  searchProps: SearchPillCoreProps;
};

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function Hero({
  language,
  loading,
  dictionaryCount,
  onLanguageChange,
  onExampleClick,
  searchProps,
}: HeroProps) {
  const examples = getLanguageExamples(language);
  const languageTag = getLanguageTag(language);
  const dictionaryLabel =
    dictionaryCount !== null
      ? `${dictionaryCount.toLocaleString()} ${
          dictionaryCount === 1 ? "word" : "words"
        }`
      : loading
        ? "Loading dictionary…"
        : null;

  return (
    <section
      aria-label="Search"
      className="pt-[34px] sm:pt-[clamp(48px,9.5vh,100px)]"
    >
      <p className="font-mono text-xs uppercase tracking-[0.18em] text-fg-3">
        A phonetic word finder
      </p>
      <h1 className="mt-3.5 text-[clamp(40px,11.6vw,54px)] leading-[0.98] tracking-[-0.018em] text-white sm:mt-5 sm:text-[clamp(46px,7.2vw,88px)]">
        Words that sound <br className="hidden sm:inline" />
        like<span className="text-white/45">...</span>
      </h1>
      <p className="mt-3.5 max-w-[33em] text-[16.5px] leading-[1.45] text-fg-2 sm:mt-[22px] sm:text-[clamp(17px,1.6vw,20px)]">
        Looking for a fun nickname, that one word you heard but didn't know how to spell, or just learning a new language? Search by entering your closest-sounding word below to find that words sound like a given word, ranked by how close they sound.
      </p>

      <SearchPill id="hero-search" variant="hero" {...searchProps} />

      <div className="ml-1 mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-fg-3 sm:ml-3 sm:mt-3 sm:text-[14.5px]">
        <LanguageSelect
          id="hero-language"
          variant="hero"
          value={language}
          onChange={onLanguageChange}
          disabled={loading}
        />
        <span>
          <span aria-hidden="true" className="hidden sm:inline">
            ·{" "}
          </span>
          or paste IPA, like{" "}
          <code className="whitespace-nowrap rounded-[5px] bg-white/[0.07] px-1.5 py-0.5 font-mono text-[13px] text-fg-2">
            /ˈdʒeɪs/
          </code>
        </span>
        {dictionaryLabel && (
          <span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·{" "}
            </span>
            <span role="status">{dictionaryLabel}</span>
          </span>
        )}
      </div>

      <div
        role="group"
        aria-labelledby="try-label"
        className="mt-7 flex flex-wrap items-center gap-2 sm:mt-[38px] sm:gap-2.5"
      >
        <span
          id="try-label"
          className="basis-full font-mono text-[11.5px] uppercase tracking-[0.16em] text-fg-3 sm:mr-2 sm:basis-auto"
        >
          Try one
        </span>
        {examples.map(([query, ipa]) => (
          <button
            key={query}
            type="button"
            onClick={() => onExampleClick(query)}
            disabled={loading}
            lang={languageTag}
            dir="auto"
            className={`flex min-h-11 flex-col items-start gap-px rounded-[14px] border border-hairline bg-white/[0.035] px-3.5 py-[9px] text-left text-white transition-colors hover:border-white/40 hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-50 sm:px-5 sm:pb-[11px] sm:pt-2.5 ${focusRing}`}
          >
            <span
              className={`leading-[1.3] ${
                isIpaQuery(query)
                  ? "font-mono text-[17px]"
                  : "text-[18px] sm:text-[19px]"
              }`}
            >
              {query}
            </span>
            {ipa && (
              <span
                dir="auto"
                className="font-mono text-xs leading-[1.45] text-fg-3 sm:text-[12.5px]"
              >
                {ipa}
              </span>
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
