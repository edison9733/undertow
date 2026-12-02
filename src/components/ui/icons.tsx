// Small inline icons. All decorative (aria-hidden): the text next to them carries the meaning.

type P = { size?: number; className?: string };
const base = (size = 16, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: false,
  className: ["icon", className].filter(Boolean).join(" "),
});

export const IconCheck = ({ size, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M5 12.5l4.2 4.2L19 7" />
  </svg>
);

export const IconCross = ({ size, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </svg>
);

export const IconWarn = ({ size, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M12 4.5l8.5 15h-17z" />
    <path d="M12 10v4M12 17.2v.1" />
  </svg>
);

export const IconDash = ({ size, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M7 12h10" />
  </svg>
);

export const IconInfo = ({ size, className }: P) => (
  <svg {...base(size, className)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8v.1" />
  </svg>
);

export const IconExternal = ({ size = 12, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 01-1 1H6a1 1 0 01-1-1V8a1 1 0 011-1h4" />
  </svg>
);

export const IconCopy = ({ size = 14, className }: P) => (
  <svg {...base(size, className)}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5" />
  </svg>
);

export const IconSearch = ({ size = 18, className }: P) => (
  <svg {...base(size, className)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </svg>
);

export const IconArrow = ({ size = 14, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export const IconChevron = ({ size = 14, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const IconSwap = ({ size = 16, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5" />
  </svg>
);

export const IconWallet = ({ size = 16, className }: P) => (
  <svg {...base(size, className)}>
    <path d="M4 7.5A2.5 2.5 0 016.5 5H18v3" />
    <rect x="4" y="8" width="16" height="11" rx="2.5" />
    <path d="M16 13.5h.1" />
  </svg>
);

export const IconGithub = ({ size = 16, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" className={["icon", className].filter(Boolean).join(" ")}>
    <path d="M12 2.5a9.5 9.5 0 00-3 18.5c.48.09.65-.2.65-.46v-1.6c-2.65.58-3.2-1.27-3.2-1.27-.44-1.1-1.06-1.4-1.06-1.4-.87-.6.06-.58.06-.58.96.07 1.46.98 1.46.98.85 1.46 2.24 1.04 2.78.8.09-.62.33-1.04.6-1.28-2.11-.24-4.33-1.06-4.33-4.7 0-1.04.37-1.89.98-2.55-.1-.24-.42-1.21.09-2.53 0 0 .8-.26 2.62.97a9.1 9.1 0 014.77 0c1.82-1.23 2.62-.97 2.62-.97.51 1.32.19 2.29.09 2.53.61.66.98 1.51.98 2.55 0 3.65-2.22 4.46-4.34 4.69.34.3.65.88.65 1.78v2.64c0 .26.17.56.66.46A9.5 9.5 0 0012 2.5z" />
  </svg>
);

/** A ring that turns while the agent works. Stops under reduced motion; the text still says what runs. */
export const Spinner = ({ size = 16, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={["spinner", className].filter(Boolean).join(" ")}>
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".22" strokeWidth="2.5" />
    <path d="M21 12a9 9 0 00-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);
