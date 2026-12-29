// Presentation helpers for ranked phonetic search results: the similarity
// bands used by the grouped feed, count labels at the display cutoff, and the
// visibility rules for Show more / Show all.

import { EXACT_RESULT_LIMIT } from "./phonetic";

export const BAND_ORDER = ["identical", "veryClose", "close", "looser"] as const;
export type ScoreBand = (typeof BAND_ORDER)[number];
export type ActiveBand = "all" | ScoreBand;

export type SearchResult = {
  word: string;
  ipa: string;
  similarity: number;
};

// Only the first 1,000 results are ever rendered. Counts at the cutoff are
// shown as lower bounds ("1000+", and "N+" for a band the cutoff lands in).
// Search keeps exact scores for this same cutoff and fuzzy scores beyond it.
export const DISPLAY_LIMIT = EXACT_RESULT_LIMIT;
export const ROW_STEP = 6;
export const INITIAL_CLOSE_ROWS = 3;

export type BandDefinition = {
  label: string;
  shortLabel: string;
  rangeLabel: string;
  matchLabel: string;
};

export const BAND_DEFINITIONS: Record<ScoreBand, BandDefinition> = {
  identical: {
    label: "Identical sound",
    shortLabel: "Identical",
    rangeLabel: "100%",
    matchLabel: "100% match",
  },
  veryClose: {
    label: "Very close",
    shortLabel: "Very close",
    rangeLabel: "75–99%",
    matchLabel: "75–99% match",
  },
  close: {
    label: "Close",
    shortLabel: "Close",
    rangeLabel: "50–74%",
    matchLabel: "50–74% match",
  },
  looser: {
    label: "Looser matches",
    shortLabel: "Looser",
    rangeLabel: "below 50%",
    matchLabel: "below 50% match",
  },
};

export type BandLimits = Record<ScoreBand, number>;

// Identical and very-close results are always expanded; Close starts with a
// short preview and Looser is collapsed behind Show more.
export const DEFAULT_LIMITS: BandLimits = {
  identical: Infinity,
  veryClose: Infinity,
  close: INITIAL_CLOSE_ROWS,
  looser: 0,
};

// Scores are chance-calibrated (0% = unrelated, 100% = identical; see
// calibrateScore in phonetic.ts). The band edges are the calibrated
// equivalents of the original raw-scale boundaries (raw 85 -> 75, raw 70 ->
// 50), so the grouping keeps its original meaning in the new units.
export function getScoreBand(similarity: number): ScoreBand {
  if (similarity === 100) return "identical";
  if (similarity >= 75) return "veryClose";
  if (similarity >= 50) return "close";
  return "looser";
}

export function formatTotalCount(total: number, limit = DISPLAY_LIMIT): string {
  return total >= limit ? `${limit}+` : String(total);
}

export type ResultGroup = {
  band: ScoreBand;
  // Items from the first `limit` results only.
  items: SearchResult[];
  // Number of results in this band across the whole ranked list.
  totalCount: number;
  // Exact count, or "N+" when this band is cut off by the display limit.
  countLabel: string;
};

export type CategorizedResults = {
  groups: ResultGroup[];
  totalCount: number;
  totalLabel: string;
};

export function categorizeResults(
  results: SearchResult[],
  limit = DISPLAY_LIMIT,
): CategorizedResults {
  const items: Record<ScoreBand, SearchResult[]> = {
    identical: [],
    veryClose: [],
    close: [],
    looser: [],
  };
  const totals: Record<ScoreBand, number> = {
    identical: 0,
    veryClose: 0,
    close: 0,
    looser: 0,
  };

  results.forEach((result, index) => {
    const band = getScoreBand(result.similarity);
    totals[band] += 1;
    if (index < limit) items[band].push(result);
  });

  const groups = BAND_ORDER.map((band) => {
    const shown = items[band];
    return {
      band,
      items: shown,
      totalCount: totals[band],
      countLabel:
        shown.length < totals[band]
          ? `${shown.length}+`
          : String(shown.length),
    };
  });

  return {
    groups,
    totalCount: results.length,
    totalLabel: formatTotalCount(results.length, limit),
  };
}

export type VisibleGroup = {
  band: ScoreBand;
  items: SearchResult[];
  totalCount: number;
  countLabel: string;
  hiddenCount: number;
};

// Initial per-band limits, with a fallback so a query whose results all land
// in Looser (for example a pasted IPA string) still opens with six rows.
export function getInitialLimits(
  results: SearchResult[],
  limit = DISPLAY_LIMIT,
): BandLimits {
  const visible = results.slice(0, limit);
  const hasVisibleRows = visible.some(
    (result) => DEFAULT_LIMITS[getScoreBand(result.similarity)] > 0,
  );
  if (hasVisibleRows || visible.length === 0) return { ...DEFAULT_LIMITS };
  return { ...DEFAULT_LIMITS, looser: ROW_STEP };
}

export function getVisibleGroups(
  groups: ResultGroup[],
  activeBand: ActiveBand,
  limits: BandLimits,
): VisibleGroup[] {
  return groups
    .filter((group) => activeBand === "all" || group.band === activeBand)
    .map((group) => {
      const items = group.items.slice(0, limits[group.band]);
      return {
        band: group.band,
        items,
        totalCount: group.totalCount,
        countLabel: group.countLabel,
        hiddenCount: group.items.length - items.length,
      };
    });
}
