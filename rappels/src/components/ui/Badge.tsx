import type { ReactNode } from "react";

export type Tone = "neutral" | "accent" | "danger" | "warn" | "ok";

// Texte de la teinte + fond très léger de la même teinte : un repère discret, jamais un aplat.
const TONE: Record<Tone, string> = {
  neutral: "border-hairline bg-surface-2 text-muted",
  accent: "border-accent/30 bg-accent/10 text-accent-ink",
  danger: "border-danger/30 bg-danger/10 text-danger",
  warn: "border-warn/30 bg-warn/10 text-warn",
  ok: "border-ok/30 bg-ok/10 text-ok",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-control border px-1.5 py-0.5 text-caption font-medium ${TONE[tone]}`}>{children}</span>;
}
