import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon } from "./Icon";

/** Choix à bascule (puce) : sélectionné = fond d'accent très léger + bordure d'accent. Se pose seul (jours, durées…). */
export function Chip({ on, children, className = "", ...rest }: { on: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const state = rest.role ? { "aria-checked": on } : { "aria-pressed": on };
  return (
    <button
      type="button"
      {...state}
      className={`inline-flex min-h-control items-center justify-center gap-1.5 rounded-control border px-3 text-body transition-colors duration-[var(--dur-fast)] ${
        on ? "border-accent bg-accent-soft font-medium text-fg" : "border-hairline-strong bg-surface text-muted hover:bg-surface-2 hover:text-fg"
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Rangée de choix de même largeur (2 ou 3 colonnes), pour un choix exclusif. */
export function ChoiceRow({ cols = 2, label, children }: { cols?: 1 | 2 | 3; label: string; children: ReactNode }) {
  const c = cols === 1 ? "grid-cols-1" : cols === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-2 ${c}`}>
      {children}
    </div>
  );
}

/** Case à cocher avec son libellé, sur toute la largeur (cible ≥ 44 px). */
export function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-control cursor-pointer items-center gap-3 rounded-control border border-hairline bg-surface-2 px-3 text-body text-fg">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
      {children}
    </label>
  );
}

/** Retour à la page précédente (en-tête des formulaires). */
export function BackLink({ href, label = "Retour" }: { href: string; label?: string }) {
  return (
    <Link href={href} aria-label={label} className="inline-flex size-[var(--control-h)] shrink-0 items-center justify-center rounded-control border border-hairline-strong bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-fg">
      <Icon icon={ChevronLeft} size={20} />
    </Link>
  );
}

/** Bloc de formulaire : un titre, du contenu, une aide discrète. */
export function FormBlock({ title, hint, children, as: Tag = "fieldset" }: { title: string; hint?: string; children: ReactNode; as?: "fieldset" | "section" }) {
  return (
    <Tag className="min-w-0 rounded-card border border-hairline bg-surface p-4 md:p-5">
      {Tag === "fieldset" ? <legend className="mb-3 float-left w-full text-body font-medium text-fg">{title}</legend> : <h2 className="mb-3 text-body font-medium text-fg">{title}</h2>}
      <div className="clear-both space-y-3">{children}</div>
      {hint && <p className="mt-3 text-small text-subtle">{hint}</p>}
    </Tag>
  );
}
