import type { LucideIcon } from "./Icon";
import { Icon } from "./Icon";
import type { ReactNode } from "react";
import type { Tone } from "./Badge";

const VALUE_TONE: Record<Tone, string> = { neutral: "text-fg", accent: "text-accent-ink", danger: "text-danger", warn: "text-warn", ok: "text-ok" };

/** Chiffre clé : un grand nombre, son libellé, une précision discrète. */
export function Stat({ label, value, hint, tone = "neutral", icon }: { label: string; value: ReactNode; hint?: string; tone?: Tone; icon?: LucideIcon }) {
  return (
    <div className="rounded-card border border-hairline bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-small text-muted">{label}</p>
        {icon && <Icon icon={icon} size={16} className="text-subtle" />}
      </div>
      <p className={`tnum mt-1 text-stat font-semibold ${VALUE_TONE[tone]}`}>{value}</p>
      {hint && <p className="mt-0.5 text-caption text-subtle">{hint}</p>}
    </div>
  );
}
