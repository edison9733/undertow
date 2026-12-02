// The Undertow mark: a surface wave, and the current beneath it running the other way.

export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className="logo">
      <rect x=".5" y=".5" width="31" height="31" rx="8" fill="#0B1A1F" stroke="#1C3640" />
      <path d="M5.5 12.5q3.5-3.6 7 0t7 0 7 0" fill="none" stroke="#9FB4BA" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" />
      <path d="M5.5 19.5q3.5 3.6 7 0t7 0 7 0" fill="none" stroke="#5CC8FF" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
