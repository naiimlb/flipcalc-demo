/** Barre de progression fine, à la couleur d'accent. */
export function Progress({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div className="h-full origin-left rounded-full bg-accent transition-transform duration-[var(--dur-slow)] ease-[var(--ease-out)]" style={{ transform: `scaleX(${v / 100})` }} />
    </div>
  );
}
