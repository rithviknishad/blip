/** The logo. The app icon, `public/icons/icon.svg`, has the same shape. */
export function BlipMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className}>
      <path d="M12 1 23 12 12 23 1 12Z" fill="var(--route)" />
      <circle cx="12" cy="12" r="4" fill="var(--ink)" />
    </svg>
  );
}
