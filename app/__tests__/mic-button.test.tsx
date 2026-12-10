import "@testing-library/jest-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import PhoneticWordFinder from "../page";

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

describe("mic button accessibility", () => {
  const ORIGINAL_FETCH = global.fetch;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    // The dictionary loader runs on mount; keep it offline and quiet.
    global.fetch = jest.fn(
      () => Promise.reject(new Error("offline")),
    ) as unknown as typeof fetch;
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    global.fetch = ORIGINAL_FETCH;
    consoleError.mockRestore();
  });

  it("exposes the dictation hint via a CSS tooltip wired with aria", async () => {
    render(<PhoneticWordFinder />);

    const mic = screen.getByRole("button", {
      name: "Enable local dictation",
    });
    // Accessible name comes from aria-label; the native title tooltip is
    // gone (replaced by the in-page CSS tooltip).
    expect(mic).toHaveAttribute("aria-label", "Enable local dictation");
    expect(mic).not.toHaveAttribute("title");
    // The tooltip is linked as the accessible description.
    expect(mic).toHaveAttribute("aria-describedby", "mic-tooltip");
    const tooltip = document.getElementById("mic-tooltip");
    expect(tooltip).toHaveAttribute("role", "tooltip");
    expect(tooltip).toHaveTextContent("Enable local dictation");
    // Hidden by default; revealed on hover and keyboard focus via CSS
    // (group-hover / group-focus-visible on the button).
    expect(tooltip?.className).toContain("opacity-0");
    expect(tooltip?.className).toContain("group-hover:opacity-100");
    expect(tooltip?.className).toContain("group-focus-visible:opacity-100");
    // Non-interactive, so it never steals clicks or focus.
    expect(tooltip?.className).toContain("pointer-events-none");
    // The outline mic carries a small down arrow: the click downloads the
    // model before recording becomes available.
    expect(
      within(mic).getByTestId("download-arrow"),
    ).toBeInTheDocument();

    // Let the offline dictionary load settle to flush pending state.
    await waitFor(() =>
      expect(
        screen.getByText(/Unable to load pronunciation dictionary/),
      ).toBeInTheDocument(),
    );
  });
});
