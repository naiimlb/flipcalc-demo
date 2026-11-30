"use client";

/** Interrupteur : la pastille glisse (transform) et le fond rose apparaît en fondu (opacity), sans rien qui bouge dans la page. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative h-9 w-16 shrink-0 rounded-full bg-line before:absolute before:-inset-1.5 before:content-['']"
    >
      <span aria-hidden className={`absolute inset-0 rounded-full bg-pink transition-opacity duration-[var(--dur-base)] ease-[var(--ease-soft)] ${checked ? "opacity-100" : "opacity-0"}`} />
      <span aria-hidden className={`absolute left-1 top-1 size-7 rounded-full bg-white shadow transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)] ${checked ? "translate-x-7" : "translate-x-0"}`} />
    </button>
  );
}
