import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const baseProps = {
  xmlns: "http://www.w3.org/2000/svg",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function SearchIcon({ className, ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <circle cx="11" cy="11" r="7.5" />
      <path d="m20.5 20.5-4.2-4.2" />
    </svg>
  );
}

export function StopIcon({ className, ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function MicIcon({ className, ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor" stroke="none" />
      <path d="M5 11v1.5a7 7 0 0 0 14 0V11" />
      <path d="M12 19.5V22" />
    </svg>
  );
}

export function MicDownloadIcon({ className, ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="8" y="2.5" width="6" height="11" rx="3" fill="currentColor" stroke="none" />
      <path d="M5 10.5a6 6 0 0 0 9.6 4.8" />
      <path d="M11 17v4" />
      <path d="M18.5 11.5v8m0 0-2.6-2.6m2.6 2.6 2.6-2.6" />
    </svg>
  );
}

export function ChevronDownIcon({ className, ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function Spinner({
  className = "",
  label,
}: {
  className?: string;
  label?: string;
}) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block shrink-0 animate-spin rounded-full border-white/25 border-t-white motion-reduce:animate-none ${className}`}
    />
  );
}

export function ExternalLinkIcon({ className, ...props }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2} className={className} {...props}>
      <path d="M7 17 17 7M9 7h8v8" />
    </svg>
  );
}
