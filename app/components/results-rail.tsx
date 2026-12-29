import type { RefObject } from "react";
import { isIpaQuery } from "../languages";
import {
  BAND_DEFINITIONS,
  type ActiveBand,
  type CategorizedResults,
} from "../utils/results";

type ResultsRailProps = {
  query: string;
  queryIpa: string;
  categorized: CategorizedResults;
  activeBand: ActiveBand;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onBandChange: (band: ActiveBand) => void;
};

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

const bandClass = (active: boolean) =>
  `flex min-h-11 shrink-0 items-center justify-between gap-2 rounded-full border px-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 rail:-mx-2.5 rail:min-h-10 rail:w-[calc(100%+20px)] rail:rounded-lg rail:px-2.5 rail:py-1.5 ${focusRing} ${
    active
      ? "border-white bg-white text-ink rail:border-transparent rail:bg-white/10 rail:text-white"
      : "border-hairline text-fg-2 hover:border-white/30 hover:text-white rail:border-transparent rail:hover:bg-white/[0.06]"
  }`;

const countClass = (active: boolean) =>
  `font-mono text-xs tabular-nums ${
    active ? "text-ink/70 rail:text-fg-2" : "text-fg-3"
  }`;

export function ResultsRail({
  query,
  queryIpa,
  categorized,
  activeBand,
  headingRef,
  onBandChange,
}: ResultsRailProps) {
  const matches = `${categorized.totalLabel} ${
    categorized.totalCount === 1 ? "match" : "matches"
  }`;

  return (
    <aside
      aria-label="Search summary"
      className="min-w-0 rail:sticky rail:top-6"
    >
      <p className="hidden font-mono text-xs uppercase tracking-[0.18em] text-fg-3 rail:block">
        You searched
      </p>
      <h2
        id="results-heading"
        ref={headingRef}
        tabIndex={-1}
        dir="auto"
        className={`mt-0 scroll-mt-6 break-words text-[28px] leading-[1.12] text-white focus:outline-none rail:mt-3 rail:text-[34px] ${
          isIpaQuery(query) ? "font-mono" : ""
        }`}
      >
        {query}
        <span className="sr-only"> results</span>
      </h2>
      <p
        dir="auto"
        className="mt-1 break-words font-mono text-[14.5px] text-fg-2 rail:text-base"
      >
        {queryIpa}
      </p>
      <p className="mt-2 text-sm leading-[1.55] text-fg-3 rail:mt-5 rail:border-t rail:border-hairline rail:pt-4">
        <strong className="inline font-normal text-base text-white rail:block">
          <span role="status">{matches}</span>
        </strong>{" "}
        <span>ranked by sound, not spelling</span>
      </p>

      <div
        role="group"
        aria-label="Filter by match strength"
        className="-mx-[18px] mt-3 flex gap-1.5 overflow-x-auto px-[18px] pb-1.5 [scrollbar-width:none] sm:-mx-7 sm:px-7 [&::-webkit-scrollbar]:hidden rail:mx-0 rail:mt-3.5 rail:flex-col rail:gap-0.5 rail:overflow-visible rail:px-0 rail:pb-0"
      >
        <button
          type="button"
          aria-pressed={activeBand === "all"}
          onClick={() => onBandChange("all")}
          className={bandClass(activeBand === "all")}
        >
          <span>All matches</span>
          <span className={countClass(activeBand === "all")}>
            {categorized.totalLabel}
          </span>
        </button>
        {categorized.groups.map((group) => {
          const definition = BAND_DEFINITIONS[group.band];
          const active = activeBand === group.band;
          return (
            <button
              key={group.band}
              type="button"
              aria-pressed={active}
              disabled={group.items.length === 0}
              onClick={() => onBandChange(group.band)}
              className={bandClass(active)}
            >
              <span className="whitespace-nowrap">
                {definition.shortLabel}
                <span
                  className={`ml-1.5 hidden font-mono text-[11.5px] rail:inline ${
                    active ? "text-white/70" : "text-fg-3"
                  }`}
                >
                  {definition.rangeLabel}
                </span>
              </span>
              <span className={countClass(active)}>{group.countLabel}</span>
            </button>
          );
        })}
      </div>

      <p className="mt-[18px] hidden text-[13.5px] rail:block">
        <a
          href="https://github.com/jasopolis/words-that-sound-like#similarity-scores"
          target="_blank"
          rel="noopener noreferrer"
          className={`text-fg-3 underline decoration-white/25 underline-offset-4 transition-colors hover:text-white ${focusRing}`}
        >
          How scores work <span aria-hidden="true">↗</span>
        </a>
      </p>
    </aside>
  );
}
