// ClinicScribe mark: a tooth with a microphone inside.
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className="logo-mark">
      <path
        d="M10 3C6 3 3.5 6 3.5 10c0 3.5 1.5 6 2.5 9.5S7.5 29 10.5 29c2.5 0 2.5-6.5 5.5-6.5s3 6.5 5.5 6.5c3 0 3.5-6 4.5-9.5s2.5-6 2.5-9.5c0-4-2.5-7-6.5-7-2.5 0-3.5 1.5-6 1.5S12.5 3 10 3Z"
        fill="var(--accent)"
      />
      <rect x="13.6" y="7" width="4.8" height="8.4" rx="2.4" fill="#fff" />
      <path d="M11.2 12.6a4.8 4.8 0 0 0 9.6 0" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M16 17.4v2.2" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
