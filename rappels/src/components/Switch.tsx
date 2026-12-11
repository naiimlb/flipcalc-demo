"use client";

/** Interrupteur : la pastille glisse (transform) et le fond d'accent apparaît en fondu (opacity), sans rien qui bouge dans la page. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative h-6 w-11 shrink-0 rounded-full border border-hairline-strong bg-surface-2 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-['']"
    >
      <span aria-hidden className={`absolute -inset-px rounded-full bg-accent transition-opacity duration-[var(--dur-base)] ease-[var(--ease-soft)] ${checked ? "opacity-100" : "opacity-0"}`} />
      <span aria-hidden className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-fg transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)] ${checked ? "translate-x-5 !bg-on-accent" : "translate-x-0"}`} />
    </button>
  );
}
