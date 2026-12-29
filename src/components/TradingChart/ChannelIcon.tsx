/** Two parallel lines, in the style of the lucide icons used by the toolbar. */
export function ChannelIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" aria-hidden="true">
      <path d="M3 13 17 3M7 21 21 11" />
    </svg>
  );
}
