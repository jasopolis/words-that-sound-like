import { getLanguageName, LANGUAGES } from "../languages";
import { ChevronDownIcon } from "./icons";

type LanguageSelectProps = {
  id: string;
  value: string;
  onChange: (language: string) => void;
  variant: "hero" | "pill";
  disabled?: boolean;
};

const WRAPPER_CLASSES: Record<LanguageSelectProps["variant"], string> = {
  hero:
    "relative inline-flex h-11 items-center rounded-lg pl-2.5 pr-8 text-sm text-white transition-colors hover:bg-white/5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-white",
  pill:
    "relative inline-flex h-11 items-center rounded-full border border-hairline pl-3.5 pr-9 text-sm text-fg-2 transition-colors hover:border-white/30 hover:text-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-white",
};

export function LanguageSelect({
  id,
  value,
  onChange,
  variant,
  disabled = false,
}: LanguageSelectProps) {
  return (
    <span
      className={`${WRAPPER_CLASSES[variant]} ${
        disabled ? "pointer-events-none opacity-50" : ""
      }`}
    >
      <label htmlFor={id} className="sr-only">
        Dictionary language
      </label>
      <span aria-hidden="true">{getLanguageName(value)}</span>
      <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-[15px] w-[15px] -translate-y-1/2 text-fg-3" />
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0 [&>option]:bg-surface [&>option]:text-white"
      >
        {LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name}
          </option>
        ))}
      </select>
    </span>
  );
}
