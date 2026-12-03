/** The Contourcast mark: one contour line rising to the head marker. Same drawing as `app/icon.svg`. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#12200f" />
      <path d="M5 22c3.5-1 4.6-7.2 8.2-7.2s3.4 4.6 5.8 4.6 3.6-7.4 7-8.4" fill="none" stroke="#dff27a" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="25.6" cy="10.6" r="3.2" fill="#dff27a" />
    </svg>
  );
}
