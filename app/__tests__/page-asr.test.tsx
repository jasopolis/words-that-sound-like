import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Page from "../page";
import type { AsrStatus, ModelState } from "../utils/asr";

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

type MockAsr = {
  status: AsrStatus;
  modelState: ModelState;
  error: string;
  busy: boolean;
  recording: boolean;
  start: jest.Mock;
  stop: jest.Mock;
};

const mockHook: { state: MockAsr; onResult?: (ipa: string) => void } = {
  state: {
    status: "idle",
    modelState: "unknown",
    error: "",
    busy: false,
    recording: false,
    start: jest.fn(),
    stop: jest.fn(),
  },
};

jest.mock("../utils/asr", () => ({
  useSpeechToIpa: (onResult: (ipa: string) => void) => {
    mockHook.onResult = onResult;
    return mockHook.state;
  },
}));

function mockDictionary() {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    text: async () => "water\t/ˈwɔtɝ/\nwatter\t/wɔtɝ/\n",
  }) as unknown as typeof fetch;
}

async function waitForDictionaryReady() {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Search" })).toBeEnabled(),
  );
}

beforeEach(() => {
  mockDictionary();
  mockHook.onResult = undefined;
  mockHook.state = {
    status: "idle",
    modelState: "unknown",
    error: "",
    busy: false,
    recording: false,
    start: jest.fn(),
    stop: jest.fn(),
  };
});

afterEach(() => jest.restoreAllMocks());

it("renders voice status and mic states, and releases the mic outside English", async () => {
  const { rerender } = render(<Page />);
  await waitForDictionaryReady();

  const idleMic = screen.getByRole("button", {
    name: "Download speech model and start recording",
  });
  fireEvent.click(idleMic);
  expect(mockHook.state.start).toHaveBeenCalledTimes(1);

  mockHook.state = {
    ...mockHook.state,
    status: "recording",
    recording: true,
  };
  rerender(<Page />);
  expect(screen.getByText("Listening… (one word per search)")).toHaveAttribute(
    "role",
    "status",
  );
  const stopMic = screen.getByRole("button", { name: "Stop recording" });
  expect(stopMic).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(stopMic);
  expect(mockHook.state.stop).toHaveBeenCalledTimes(1);

  mockHook.state = {
    ...mockHook.state,
    status: "loading",
    modelState: "downloading",
    recording: false,
    busy: true,
  };
  rerender(<Page />);
  expect(screen.getByRole("status", { name: "Loading speech model" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Download speech model/ })).toBeDisabled();

  mockHook.state = {
    ...mockHook.state,
    status: "transcribing",
    modelState: "ready",
    busy: true,
  };
  rerender(<Page />);
  expect(screen.getByText("Transcribing…")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Search by voice" })).toBeDisabled();

  mockHook.state = {
    ...mockHook.state,
    status: "error",
    error: "Microphone permission was denied.",
    busy: false,
  };
  rerender(<Page />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Microphone permission was denied.",
  );
  expect(screen.getByRole("button", { name: "Search by voice" })).toBeTruthy();

  mockHook.state.stop.mockClear();
  fireEvent.change(screen.getByRole("combobox", { name: "Dictionary language" }), {
    target: { value: "fr_FR" },
  });
  expect(mockHook.state.stop).toHaveBeenCalledTimes(1);
  await waitForDictionaryReady();
  expect(
    screen.queryByRole("button", {
      name: /Download speech model|Search by voice|Stop recording/,
    }),
  ).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("searches from a transcript and ignores late transcripts outside English", async () => {
  render(<Page />);
  await waitForDictionaryReady();

  act(() => mockHook.onResult?.("ˈwɔtɝ"));
  expect(screen.getByRole("searchbox")).toHaveValue("/ˈwɔtɝ/");
  expect(
    await screen.findByRole("link", { name: 'Open "watter" on Wiktionary' }),
  ).toBeTruthy();
  expect(screen.getByText("2 matches")).toBeTruthy();

  fireEvent.change(screen.getByRole("combobox", { name: "Dictionary language" }), {
    target: { value: "fr_FR" },
  });
  await waitForDictionaryReady();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "casa" },
  });

  act(() => mockHook.onResult?.("bonjour"));
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(screen.getByRole("searchbox")).toHaveValue("casa");
  expect(screen.queryByText(/matches$/)).toBeNull();
});
