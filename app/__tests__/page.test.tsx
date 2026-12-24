import { render, screen } from "@testing-library/react";
import Page from "../page";

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    text: async () => "hello\t/həˈloʊ/\n",
  }) as unknown as typeof fetch;
});

afterEach(() => jest.restoreAllMocks());

it("shows the voice beta tooltip and local-processing note", async () => {
  render(<Page />);

  const mic = await screen.findByRole("button", {
    name: "Download speech model and start recording",
  });
  expect(mic.getAttribute("title")).toBe("IPA speech-to-text (beta)");
  expect(screen.getByRole("searchbox").getAttribute("placeholder")).toBe(
    "Enter word or IPA, or record a snippet (beta) ->",
  );
  expect(
    screen.getByText(/Your recordings always stay on your device/),
  ).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: "wtsl-feedback@jsliu.dev" })
      .getAttribute("href"),
  ).toBe("mailto:wtsl-feedback@jsliu.dev");
});
