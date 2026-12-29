import {
  BAND_ORDER,
  DEFAULT_LIMITS,
  DISPLAY_LIMIT,
  ROW_STEP,
  categorizeResults,
  formatTotalCount,
  getInitialLimits,
  getScoreBand,
  getVisibleGroups,
  type BandLimits,
  type SearchResult,
} from "../results";

const makeResults = (scores: number[]): SearchResult[] =>
  scores.map((similarity, index) => ({
    word: `word-${index}`,
    ipa: `/${index}/`,
    similarity,
  }));

const fullLimits: BandLimits = {
  identical: Infinity,
  veryClose: Infinity,
  close: Infinity,
  looser: Infinity,
};

describe("getScoreBand", () => {
  it.each([
    [100, "identical"],
    [99, "veryClose"],
    [85, "veryClose"],
    [84, "close"],
    [70, "close"],
    [69, "looser"],
    [0, "looser"],
  ] as const)("maps %i to %s", (score, band) => {
    expect(getScoreBand(score)).toBe(band);
  });
});

describe("formatTotalCount", () => {
  it("shows an exact count below the display limit", () => {
    expect(formatTotalCount(0)).toBe("0");
    expect(formatTotalCount(999)).toBe("999");
  });

  it("uses the display limit with a plus once it is reached", () => {
    expect(DISPLAY_LIMIT).toBe(1000);
    expect(formatTotalCount(1000)).toBe("1000+");
    expect(formatTotalCount(1001)).toBe("1000+");
  });

  it("supports a custom limit", () => {
    expect(formatTotalCount(1, 2)).toBe("1");
    expect(formatTotalCount(2, 2)).toBe("2+");
  });
});

describe("categorizeResults", () => {
  it("groups results into ordered bands with exact counts", () => {
    const categorized = categorizeResults(
      makeResults([100, 100, 99, 85, 84, 70, 69, 31]),
    );

    expect(categorized.groups.map((group) => group.band)).toEqual(BAND_ORDER);
    expect(categorized.totalCount).toBe(8);
    expect(categorized.totalLabel).toBe("8");
    expect(
      categorized.groups.map((group) => [
        group.band,
        group.items.length,
        group.totalCount,
        group.countLabel,
      ]),
    ).toEqual([
      ["identical", 2, 2, "2"],
      ["veryClose", 2, 2, "2"],
      ["close", 2, 2, "2"],
      ["looser", 2, 2, "2"],
    ]);
  });

  it("keeps exact band counts at 999 and cuts off at 1000", () => {
    const at999 = categorizeResults(makeResults(Array(999).fill(80)));
    expect(at999.totalLabel).toBe("999");
    expect(at999.groups[2].items).toHaveLength(999);
    expect(at999.groups[2].countLabel).toBe("999");

    const at1000 = categorizeResults(makeResults(Array(1000).fill(80)));
    expect(at1000.totalLabel).toBe("1000+");
    expect(at1000.groups[2].items).toHaveLength(1000);
    expect(at1000.groups[2].countLabel).toBe("1000");
  });

  it("caps displayed items at 1000 and marks the truncated band with N+", () => {
    const results = makeResults([
      100,
      ...Array(900).fill(78),
      ...Array(100).fill(57),
    ]);
    const categorized = categorizeResults(results);

    expect(categorized.totalCount).toBe(1001);
    expect(categorized.totalLabel).toBe("1000+");
    expect(categorized.groups.map((group) => group.items.length)).toEqual([
      1, 0, 900, 99,
    ]);
    expect(categorized.groups.map((group) => group.totalCount)).toEqual([
      1, 0, 900, 100,
    ]);
    expect(categorized.groups.map((group) => group.countLabel)).toEqual([
      "1",
      "0",
      "900",
      "99+",
    ]);
  });

  it("does not hide a truncated band's existence when no items fit", () => {
    const categorized = categorizeResults(makeResults([80, 80, 80, 50, 50]), 3);
    expect(categorized.totalLabel).toBe("3+");
    expect(categorized.groups[2].countLabel).toBe("3");
    expect(categorized.groups[3]).toMatchObject({
      items: [],
      totalCount: 2,
      countLabel: "0+",
    });
  });
});

describe("getInitialLimits", () => {
  it("opens identical and very close fully, close with 3 rows, looser with 0", () => {
    expect(getInitialLimits(makeResults([100, 95, 80, 60]))).toEqual({
      identical: Infinity,
      veryClose: Infinity,
      close: 3,
      looser: 0,
    });
    expect(DEFAULT_LIMITS.close).toBe(3);
    expect(ROW_STEP).toBe(6);
  });

  it("opens the first non-empty band with 6 rows when all results are looser", () => {
    expect(getInitialLimits(makeResults([60, 50, 40, 35]))).toEqual({
      identical: Infinity,
      veryClose: Infinity,
      close: 3,
      looser: 6,
    });
  });

  it("handles empty results and cutoff-only visible results", () => {
    expect(getInitialLimits([])).toEqual(DEFAULT_LIMITS);
    expect(getInitialLimits(makeResults([50, 50, 100]), 2)).toEqual({
      identical: Infinity,
      veryClose: Infinity,
      close: 3,
      looser: 6,
    });
  });
});

describe("getVisibleGroups", () => {
  const categorized = categorizeResults(
    makeResults([100, 95, 90, 80, 75, 60, 50, 40]),
  );

  it("slices each band by its limit and reports hidden rows", () => {
    const groups = getVisibleGroups(categorized.groups, "all", {
      identical: Infinity,
      veryClose: Infinity,
      close: 1,
      looser: 2,
    });

    expect(
      groups.map((group) => [
        group.band,
        group.items.length,
        group.hiddenCount,
        group.countLabel,
      ]),
    ).toEqual([
      ["identical", 1, 0, "1"],
      ["veryClose", 2, 0, "2"],
      ["close", 1, 1, "2"],
      ["looser", 2, 1, "3"],
    ]);
  });

  it("filters to a single band when one is active", () => {
    const limited = getVisibleGroups(categorized.groups, "looser", {
      ...DEFAULT_LIMITS,
      looser: 1,
    });
    expect(limited).toHaveLength(1);
    expect(limited[0]).toMatchObject({
      band: "looser",
      totalCount: 3,
      countLabel: "3",
      hiddenCount: 2,
    });
    expect(limited[0].items).toHaveLength(1);

    const all = getVisibleGroups(categorized.groups, "veryClose", fullLimits);
    expect(all[0].items).toHaveLength(2);
    expect(all[0].hiddenCount).toBe(0);
  });
});
