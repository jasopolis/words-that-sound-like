import {
  BAND_DEFINITIONS,
  ROW_STEP,
  type VisibleGroup,
} from "../utils/results";
import { getWiktionaryUrl } from "../utils/wiktionary";

type ResultsFeedProps = {
  language: string;
  languageTag: string;
  visibleGroups: VisibleGroup[];
  totalLabel: string;
  shownCount: number;
  remainingCount: number;
  onShowMore: () => void;
  onShowAll: () => void;
};

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function ResultsFeed({
  language,
  languageTag,
  visibleGroups,
  totalLabel,
  shownCount,
  remainingCount,
  onShowMore,
  onShowAll,
}: ResultsFeedProps) {
  const groups = visibleGroups.filter((group) => group.items.length > 0);
  if (groups.length === 0) {
    return (
      <p className="px-1 py-2 text-[15px] text-fg-2">No words in this band.</p>
    );
  }

  return (
    <div className="min-w-0">
      {groups.map((group, index) => {
        const definition = BAND_DEFINITIONS[group.band];
        const countWord = group.totalCount === 1 ? "word" : "words";
        return (
          <section
            key={group.band}
            aria-labelledby={`group-${group.band}`}
            className={index > 0 ? "mt-1.5" : ""}
          >
            <h3
              id={`group-${group.band}`}
              className={`flex items-baseline gap-2 border-b border-white/30 px-0.5 pb-2 sm:gap-2.5 ${
                index === 0 ? "pt-0" : "pt-4"
              }`}
            >
              <span className="text-base text-white sm:text-[17px]">
                {definition.label}
              </span>
              <span className="whitespace-nowrap font-mono text-xs text-fg-3">
                {definition.matchLabel}
              </span>
              <span className="ml-auto whitespace-nowrap text-[13px] text-fg-3">
                {group.countLabel} {countWord}
              </span>
            </h3>
            <ol lang={languageTag}>
              {group.items.map((result, rowIndex) => {
                const wiktionaryUrl = getWiktionaryUrl(
                  result.word,
                  language,
                );
                return (
                  <li
                    key={`${result.word}-${result.ipa}-${rowIndex}`}
                    className="flex items-center justify-between gap-2.5 border-b border-white/[0.08] px-0.5 py-2.5 transition-colors hover:bg-white/[0.035] focus-within:bg-white/[0.035] [contain-intrinsic-size:auto_60px] [content-visibility:auto] sm:gap-4 sm:px-1 sm:py-[9px]"
                  >
                    <div className="min-w-0">
                      {wiktionaryUrl ? (
                        <a
                          href={wiktionaryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open "${result.word}" on Wiktionary`}
                          title="Open on Wiktionary"
                          dir="auto"
                          className={`inline-block max-w-full break-words text-[19px] leading-[1.3] text-white underline decoration-white/25 underline-offset-4 transition-colors hover:decoration-white/85 sm:text-xl ${focusRing}`}
                        >
                          {result.word}
                        </a>
                      ) : (
                        <span
                          dir="auto"
                          className="inline-block max-w-full break-words text-[19px] leading-[1.3] text-white sm:text-xl"
                        >
                          {result.word}
                        </span>
                      )}
                      <span
                        dir="auto"
                        className="mt-px block break-words font-mono text-[13px] text-fg-3"
                      >
                        {result.ipa}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                      <span
                        aria-hidden="true"
                        className="block h-1 w-12 overflow-hidden rounded-full bg-white/15 sm:w-[72px]"
                      >
                        <span
                          className={`block h-full rounded-full bg-white ${
                            result.similarity === 100
                              ? "opacity-100"
                              : "opacity-80"
                          }`}
                          style={{ width: `${result.similarity}%` }}
                        />
                      </span>
                      <span className="w-[38px] text-right font-mono text-[13.5px] tabular-nums text-white sm:w-[42px] sm:text-sm">
                        {result.similarity}%
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}

      <div className="mt-[22px] flex flex-wrap items-center justify-between gap-3 max-sm:justify-center">
        <p
          role="status"
          className="text-sm text-fg-3 max-sm:basis-full max-sm:text-center"
        >
          Showing {shownCount} of {totalLabel}
        </p>
        {remainingCount > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onShowMore}
              className={`h-11 rounded-full border border-white/35 px-5 text-[15px] text-white transition-colors hover:border-white hover:bg-white/10 ${focusRing}`}
            >
              Show {Math.min(ROW_STEP, remainingCount)} more
            </button>
            <button
              type="button"
              onClick={onShowAll}
              className={`h-11 px-2 text-[15px] text-fg-2 underline decoration-white/30 underline-offset-4 transition-colors hover:text-white hover:decoration-white ${focusRing}`}
            >
              Show all ({totalLabel})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
