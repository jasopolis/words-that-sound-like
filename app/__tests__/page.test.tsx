import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Page from "../page";

let mockSearchParams = new URLSearchParams();
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
}));

const formatDictionary = (entries: [string, string][]) =>
  entries.map(([word, ipa]) => `${word}\t${ipa}`).join("\n");

function mockDictionary(text: string, ok = true) {
  global.fetch = jest.fn().mockResolvedValue({
    ok,
    text: async () => text,
  }) as unknown as typeof fetch;
}

async function waitForDictionaryReady() {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Search" })).toBeEnabled(),
  );
}

async function searchFor(query: string) {
  const input = await screen.findByRole("searchbox");
  fireEvent.change(input, { target: { value: query } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

const WATER_DICTIONARY = formatDictionary([
  ["water", "/ˈwɔtɝ/"],
  ["watter", "/wɔtɝ/"],
  ["vclose1", "/ˈwɔdɝ/"],
  ["vclose2", "/ˈwɔdɝ/"],
  ...Array.from(
    { length: 8 },
    (_, index) => [`close${index}`, "/ˈwɔtɹ/"] as [string, string],
  ),
  ...Array.from(
    { length: 5 },
    (_, index) => [`loose${index}`, "/ˈwɔtɝfɔl/"] as [string, string],
  ),
]);

beforeEach(() => {
  mockSearchParams = new URLSearchParams();
  window.history.replaceState({}, "", "/");
  mockDictionary("hello\t/həˈloʊ/\n");
});

afterEach(() => jest.restoreAllMocks());

it("renders the sound-map hero, voice note, privacy copy, and project links", async () => {
  render(<Page />);

  const mic = await screen.findByRole("button", {
    name: "Download speech model and start recording",
  });
  expect(mic.getAttribute("title")).toBe("IPA speech-to-text (beta)");
  expect(screen.getByRole("searchbox").getAttribute("placeholder")).toBe(
    "Type a word or IPA…",
  );
  expect(screen.getByText(/A phonetic word finder/)).toBeTruthy();
  expect(screen.getByText(/Your recordings always stay on your device/)).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "wtsl-feedback@jsliu.dev" }).getAttribute("href"),
  ).toBe("mailto:wtsl-feedback@jsliu.dev");
  expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute(
    "href",
    "#main",
  );
  expect(screen.getByRole("link", { name: "See on GitHub" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "open-dict-data/ipa-dict" })).toBeTruthy();
  const dictionaryStatus = await screen.findByRole("status");
  expect(dictionaryStatus).toHaveTextContent("1 word");
  expect(dictionaryStatus).toHaveClass("hidden", "sm:inline");
});

it("runs a search from an example sound card", async () => {
  mockDictionary("water\t/ˈwɔtɝ/\nwatter\t/wɔtɝ/\n");
  render(<Page />);
  await waitForDictionaryReady();

  fireEvent.click(screen.getByRole("button", { name: /water/ }));
  expect(await screen.findByText("2 matches")).toBeTruthy();
  expect(screen.getByRole("searchbox")).toHaveValue("water");
  expect(window.location.search).toBe("?q=water");
});

it("loads, tokenizes, searches, and focuses the grouped results", async () => {
  mockDictionary("night\t/naɪt/\nknight\t/naɪt/\n");
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("night");

  expect(
    await screen.findByRole("link", { name: 'Open "knight" on Wiktionary' }),
  ).toBeTruthy();
  expect(screen.getByText("2 matches")).toBeTruthy();
  expect(screen.getByText("Showing 2 of 2")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 3, name: /Identical sound/ })).toHaveTextContent(
    "2 words",
  );
  expect(screen.getByRole("button", { name: /^Very close/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Close/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Looser/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^All matches/ })).toHaveTextContent("2");

  const heading = screen.getByRole("heading", { level: 2, name: /night results/ });
  await waitFor(() => expect(heading).toHaveFocus());
  expect(window.location.search).toBe("?q=night");
});

it("groups by score band, paginates by six, and resets on a new search", async () => {
  mockDictionary(WATER_DICTIONARY);
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("water");

  expect(await screen.findByText("17 matches")).toBeTruthy();
  expect(screen.getByText("Showing 7 of 17")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(7);
  expect(screen.getByRole("heading", { level: 3, name: /^Close/ })).toHaveTextContent(
    "8 words",
  );
  expect(screen.queryByRole("heading", { level: 3, name: /Looser/ })).toBeNull();

  const waterRow = screen
    .getByRole("link", { name: 'Open "water" on Wiktionary' })
    .closest("li") as HTMLElement;
  expect(within(waterRow).getByText("100%")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show 6 more" }));
  await waitFor(() =>
    expect(screen.getByText("Showing 13 of 17")).toBeTruthy(),
  );
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(13);
  expect(screen.getByRole("heading", { level: 3, name: /Looser matches/ })).toHaveTextContent(
    "5 words",
  );

  fireEvent.click(screen.getByRole("button", { name: "Show 4 more" }));
  expect(screen.getByText("Showing 17 of 17")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(17);
  expect(screen.queryByRole("button", { name: /Show .* more/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await waitFor(() =>
    expect(screen.getByText("Showing 7 of 17")).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Show all (17)" }));
  expect(screen.getByText("Showing 17 of 17")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(17);
});

it("filters by band and opens filtered bands with at least six rows", async () => {
  mockDictionary(WATER_DICTIONARY);
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("water");
  await screen.findByText("17 matches");

  const closeFilter = screen.getByRole("button", { name: /^Close/ });
  fireEvent.click(closeFilter);
  expect(closeFilter).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(6);
  expect(screen.getByText("Showing 6 of 8")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
  expect(screen.getByText("Showing 8 of 8")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(8);

  const looserFilter = screen.getByRole("button", { name: /^Looser/ });
  fireEvent.click(looserFilter);
  expect(looserFilter).toHaveAttribute("aria-pressed", "true");
  expect(closeFilter).toHaveAttribute("aria-pressed", "false");
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
    "Looser matches",
  );
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(5);
  expect(screen.getByText("Showing 5 of 5")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /^All matches/ }));
  expect(screen.getByText("Showing 17 of 17")).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(4);

  fireEvent.click(screen.getByRole("button", { name: /^Identical/ }));
  expect(screen.getByText("Showing 2 of 2")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(2);
});

it("reveals six rows across bands when Show more spills into the next band", async () => {
  mockDictionary(
    formatDictionary([
      ["water", "/ˈwɔtɝ/"],
      ...Array.from(
        { length: 4 },
        (_, index) => [`close${index}`, "/ˈwɔtɹ/"] as [string, string],
      ),
      ...Array.from(
        { length: 6 },
        (_, index) => [`loose${index}`, "/ˈwɔtɝfɔl/"] as [string, string],
      ),
    ]),
  );
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("water");

  expect(await screen.findByText("11 matches")).toBeTruthy();
  expect(screen.getByText("Showing 4 of 11")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Show 6 more" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show 6 more" }));
  expect(screen.getByText("Showing 10 of 11")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(10);
  expect(screen.getByRole("button", { name: "Show 1 more" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
  expect(screen.getByText("Showing 11 of 11")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Show .* more/ })).toBeNull();
});

it("reports a search submitted before the dictionary finishes loading", async () => {
  global.fetch = jest.fn(
    () => new Promise(() => {}),
  ) as unknown as typeof fetch;
  render(<Page />);

  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "water" } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Dictionary not loaded. Please wait.",
  );
  const dictionaryStatus = screen.getByRole("status");
  expect(dictionaryStatus).toHaveTextContent("Loading dictionary…");
  expect(dictionaryStatus).toHaveClass("hidden", "sm:inline");
});

it("falls back to six looser rows for an IPA query with no closer matches", async () => {
  mockDictionary(
    formatDictionary(
      Array.from(
        { length: 8 },
        (_, index) => [`word${index}`, "/ˈwɔtɝ/"] as [string, string],
      ),
    ),
  );
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("/dʒeɪs/");

  expect(await screen.findByText("8 matches")).toBeTruthy();
  expect(screen.getByText("Showing 6 of 8")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(6);
  expect(
    screen.getByRole("heading", { level: 3, name: /Looser matches/ }),
  ).toHaveTextContent("8 words");
  expect(screen.getByRole("button", { name: /^All matches/ })).toHaveTextContent("8");
  expect(screen.getByRole("button", { name: /^Looser/ })).toHaveTextContent("8");

  fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
  expect(screen.getByText("Showing 8 of 8")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(8);
});

it("shows 1000+ totals and N+ for a band truncated by the display cutoff", async () => {
  mockDictionary(
    formatDictionary([
      ["water", "/ˈwɔtɝ/"],
      ...Array.from(
        { length: 900 },
        (_, index) => [`close${index}`, "/ˈwɔtɹ/"] as [string, string],
      ),
      ...Array.from(
        { length: 100 },
        (_, index) => [`loose${index}`, "/ˈwɔtɝfɔl/"] as [string, string],
      ),
    ]),
  );
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("water");

  expect(await screen.findByText("1000+ matches", {}, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^All matches/ })).toHaveTextContent(
    "1000+",
  );
  expect(screen.getByRole("button", { name: /^Looser/ })).toHaveTextContent(
    "99+",
  );
  expect(screen.getByText("Showing 4 of 1000+")).toBeTruthy();
  expect(
    screen.getByRole("heading", { level: 3, name: /Identical sound/ }),
  ).toHaveTextContent("1 word");
  expect(screen.getByRole("heading", { level: 3, name: /^Close/ })).toHaveTextContent(
    "900 words",
  );
  expect(screen.queryByRole("heading", { level: 3, name: /Looser/ })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /^Looser/ }));
  expect(screen.getByText("Showing 6 of 99+")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(6);
  expect(
    screen.getByRole("heading", { level: 3, name: /Looser matches/ }),
  ).toHaveTextContent("99+ words");
  expect(screen.getByRole("button", { name: "Show 6 more" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Show all (99+)" })).toBeTruthy();
});

it("mounts large Show all result lists in DOM chunks", async () => {
  mockDictionary(
    formatDictionary([
      ["water", "/ˈwɔtɝ/"],
      ...Array.from(
        { length: 200 },
        (_, index) =>
          [`close${String(index).padStart(3, "0")}`, "/ˈwɔtɹ/"] as [
            string,
            string,
          ],
      ),
    ]),
  );
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("water");

  expect(await screen.findByText("201 matches")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show all (201)" }));
  expect(screen.getByText("Showing 201 of 201")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(49);
  expect(
    screen.getByRole("button", { name: "Load more results" }),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Load more results" }));
  expect(screen.getAllByRole("link", { name: /^Open "/ })).toHaveLength(97);
});

it("switches dictionaries, hides voice search outside English, and syncs the URL", async () => {
  render(<Page />);
  await waitForDictionaryReady();
  expect(
    screen.getByRole("button", { name: "Download speech model and start recording" }),
  ).toBeTruthy();
  expect(screen.getByText("/ˈwɔtɝ/")).toBeTruthy();

  const languageSelect = screen.getByRole("combobox", {
    name: "Dictionary language",
  });
  fireEvent.change(languageSelect, { target: { value: "en_UK" } });
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_UK.txt",
    ),
  );
  await waitForDictionaryReady();
  expect(screen.getByText("/wˈɔːtɐ/")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Download speech model and start recording" }),
  ).toBeTruthy();
  expect(window.location.search).toBe("?lang=en_UK");

  fireEvent.change(languageSelect, { target: { value: "fr_FR" } });
  await waitForDictionaryReady();
  expect(
    screen.queryByRole("button", {
      name: /Download speech model|Search by voice|Stop recording/,
    }),
  ).toBeNull();
  expect(screen.getByText("maison")).toBeTruthy();
  expect(screen.getByText("/mɛzɔ̃/")).toBeTruthy();
  expect(window.location.search).toBe("?lang=fr_FR");

  fireEvent.change(languageSelect, { target: { value: "en_US" } });
  await waitForDictionaryReady();
  expect(window.location.search).toBe("");
});

it("clears results on language change and keeps q in the shared URL", async () => {
  mockDictionary("night\t/naɪt/\nknight\t/naɪt/\n");
  render(<Page />);
  await waitForDictionaryReady();
  await searchFor("night");
  await screen.findByText("2 matches");
  expect(window.location.search).toBe("?q=night");

  fireEvent.change(screen.getByRole("combobox", { name: "Dictionary language" }), {
    target: { value: "en_UK" },
  });
  await waitForDictionaryReady();
  expect(screen.queryByText("2 matches")).toBeNull();
  expect(screen.getByRole("button", { name: "Download speech model and start recording" })).toBeTruthy();
  expect(window.location.search).toBe("?q=night&lang=en_UK");

  fireEvent.change(screen.getByRole("combobox", { name: "Dictionary language" }), {
    target: { value: "en_US" },
  });
  await waitForDictionaryReady();
  expect(window.location.search).toBe("?q=night");
});

it("hydrates an initial query and language from the URL once", async () => {
  mockSearchParams = new URLSearchParams("q=knight&lang=en_UK");
  window.history.replaceState({}, "", "/?q=knight&lang=en_UK");
  mockDictionary("knight\t/naɪt/\nnight\t/naɪt/\n");
  render(<Page />);

  expect(
    await screen.findByRole("link", { name: 'Open "night" on Wiktionary' }),
  ).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledWith(
    "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_UK.txt",
  );
  expect(screen.getByRole("combobox", { name: "Dictionary language" })).toHaveValue(
    "en_UK",
  );
  expect(screen.getByRole("searchbox")).toHaveValue("knight");
  expect(window.location.search).toBe("?q=knight&lang=en_UK");
});

it("reports empty queries and unknown words", async () => {
  render(<Page />);
  await waitForDictionaryReady();

  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Please enter a word or IPA notation",
  );

  await searchFor("missing");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    'Could not find pronunciation for "missing". Try IPA notation.',
  );
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
});

it("reports when microphone capture is unavailable", async () => {
  render(<Page />);
  await waitForDictionaryReady();

  fireEvent.click(
    screen.getByRole("button", {
      name: "Download speech model and start recording",
    }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Microphone capture is not available in this browser.",
  );
});

it("shows an error when the dictionary cannot be loaded", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockDictionary("", false);
  render(<Page />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Unable to load pronunciation dictionary. Please check your connection.",
  );
  expect(screen.queryByText(/words$/)).toBeNull();
});
