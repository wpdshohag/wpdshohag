/** A khata page with its margin rule and one entry. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <path d="M3 3h18.5L25 6.5V25H3z" fill="var(--color-brand)" />
      <path d="M9 3v22" stroke="var(--logo-line, #fff)" strokeWidth="1.5" />
      <path d="M12.5 10H21M12.5 15H21M12.5 20h5" stroke="var(--logo-line, #fff)" strokeWidth="2" />
    </svg>
  );
}
export function Wordmark() {
  return <span className="inline-flex items-center gap-2 text-xl font-bold"><Logo /> DokanOS</span>;
}
