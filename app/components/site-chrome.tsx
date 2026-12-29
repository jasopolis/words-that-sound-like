import Link from "next/link";
import { ExternalLinkIcon } from "./icons";

const GITHUB_URL = "https://github.com/jasopolis/words-that-sound-like";
const IPA_DICT_URL = "https://github.com/open-dict-data/ipa-dict";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function BackgroundGlyphs() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden"
    >
      <span className="absolute right-[3vw] top-[7vh] -rotate-[9deg] font-sans text-[clamp(220px,30vw,460px)] leading-none text-white opacity-[0.04] max-sm:-right-[70px] max-sm:top-[30px] max-sm:text-[230px]">
        ə
      </span>
      <span className="absolute bottom-[-7vh] right-[27vw] rotate-[7deg] font-sans text-[clamp(160px,19vw,300px)] leading-none text-white opacity-[0.028] max-sm:hidden">
        ʃ
      </span>
    </div>
  );
}

export function SiteHeader() {
  return (
    <header className="relative z-10">
      <div className="mx-auto flex h-[54px] w-full max-w-[1120px] items-center justify-between gap-4 px-[18px] sm:h-16 sm:px-7">
        <Link
          href="/"
          onClick={(event) => {
            event.preventDefault();
            window.location.assign("/");
          }}
          className={`whitespace-nowrap text-[15.5px] text-white sm:text-[17px] ${focusRing}`}
        >
          Words that sound like...
        </Link>
        <nav
          aria-label="Project links"
          className="flex items-center gap-4 sm:gap-[22px]"
        >
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 py-2 text-[13.5px] text-fg-2 transition-colors hover:text-white hover:underline hover:underline-offset-4 sm:text-sm ${focusRing}`}
          >
            GitHub <ExternalLinkIcon className="h-3.5 w-3.5" />
          </a>
          <a
            href={IPA_DICT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 py-2 text-[13.5px] text-fg-2 transition-colors hover:text-white hover:underline hover:underline-offset-4 sm:text-sm ${focusRing}`}
          >
            Data<span className="hidden sm:inline">&nbsp;source</span>{" "}
            <ExternalLinkIcon className="h-3.5 w-3.5" />
          </a>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative z-10 mt-12 border-t border-white/10">
      <div className="mx-auto flex w-full max-w-[1120px] flex-wrap items-start justify-between gap-x-8 gap-y-2.5 px-[18px] pb-[18px] pt-3.5 text-xs leading-[1.55] text-fg-3 sm:px-7 sm:pb-[22px] sm:pt-4 sm:text-[12.5px]">
        <p className="max-w-[760px]">
          Voice search (beta) runs entirely in your browser — the model
          downloads on first use. Your recordings always stay on your device,
          and no tracking or other data is collected. The model is English-only
          and may be less accurate on some words. Feedback:{" "}
          <a
            href="mailto:wtsl-feedback@jsliu.dev"
            className={`whitespace-nowrap text-fg-2 underline decoration-white/30 underline-offset-[3px] transition-colors hover:text-white hover:decoration-white ${focusRing}`}
          >
            wtsl-feedback@jsliu.dev
          </a>
        </p>
        <p className="flex flex-wrap gap-x-[18px] gap-y-1.5 whitespace-nowrap">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`text-fg-2 underline decoration-white/30 underline-offset-[3px] transition-colors hover:text-white hover:decoration-white ${focusRing}`}
          >
            See on GitHub
          </a>
          <a
            href={IPA_DICT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`text-fg-2 underline decoration-white/30 underline-offset-[3px] transition-colors hover:text-white hover:decoration-white ${focusRing}`}
          >
            open-dict-data/ipa-dict
          </a>
        </p>
      </div>
    </footer>
  );
}
