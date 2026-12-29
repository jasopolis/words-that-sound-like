import type { AsrStatus, ModelState } from "../utils/asr";
import {
  MicDownloadIcon,
  MicIcon,
  SearchIcon,
  Spinner,
  StopIcon,
} from "./icons";

export type SearchPillProps = {
  id: string;
  variant: "hero" | "compact";
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  asrEnabled: boolean;
  asrStatus: AsrStatus;
  asrModelState: ModelState;
  asrBusy: boolean;
  asrRecording: boolean;
  onMicToggle: () => void;
};

export type SearchPillCoreProps = Omit<SearchPillProps, "id" | "variant">;

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function SearchPill({
  id,
  variant,
  value,
  onChange,
  onSubmit,
  disabled = false,
  asrEnabled,
  asrStatus,
  asrModelState,
  asrBusy,
  asrRecording,
  onMicToggle,
}: SearchPillProps) {
  const compact = variant === "compact";
  const micLabel = asrRecording
    ? "Stop recording"
    : asrModelState === "ready"
      ? "Search by voice"
      : "Download speech model and start recording";

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className={`flex items-center rounded-full border border-white/15 bg-surface shadow-pill transition-colors focus-within:border-white/50 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-white ${
        compact
          ? "h-[52px] w-full min-w-0 max-w-[600px] flex-[1_1_100%] gap-1 pl-[18px] pr-1.5 sm:flex-[1_1_340px]"
          : "mt-[34px] h-16 w-full max-w-[760px] gap-1 pl-[22px] pr-2 max-sm:mt-[26px] max-sm:h-14 max-sm:gap-0.5 max-sm:pl-4 max-sm:pr-1.5"
      }`}
    >
      <SearchIcon
        className={`mr-1.5 shrink-0 text-fg-3 ${
          compact ? "h-[18px] w-[18px]" : "h-5 w-5"
        }`}
      />
      <label htmlFor={id} className="sr-only">
        Word or IPA to search
      </label>
      <input
        id={id}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Type a word or IPA…"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        dir="auto"
        className={`h-full min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-white/60 [&::-webkit-search-cancel-button]:appearance-none ${
          compact
            ? "text-[17px]"
            : "text-[19px] max-sm:text-[17px]"
        }`}
      />
      {asrEnabled && (
        <button
          type="button"
          onClick={onMicToggle}
          disabled={asrBusy}
          aria-label={micLabel}
          title="IPA speech-to-text (beta)"
          aria-pressed={asrRecording}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${focusRing} ${
            asrRecording
              ? "bg-red-700 text-white hover:bg-red-600"
              : "text-fg-2 hover:bg-white/10 hover:text-white"
          }`}
        >
          {asrRecording ? (
            <StopIcon className="h-5 w-5" />
          ) : asrStatus === "loading" ? (
            <Spinner label="Loading speech model" className="h-5 w-5 border-2" />
          ) : asrModelState === "ready" ? (
            <MicIcon className="h-5 w-5" />
          ) : (
            <MicDownloadIcon className="h-5 w-5" />
          )}
        </button>
      )}
      <button
        type="submit"
        disabled={disabled}
        aria-label="Search"
        className={`grid shrink-0 place-items-center rounded-full bg-white text-ink transition-colors hover:bg-[#e8ecf1] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing} ${
          compact ? "h-11 w-11" : "h-12 w-12 max-sm:h-11 max-sm:w-11"
        }`}
      >
        <SearchIcon className={compact ? "h-[18px] w-[18px]" : "h-5 w-5"} />
      </button>
    </form>
  );
}
