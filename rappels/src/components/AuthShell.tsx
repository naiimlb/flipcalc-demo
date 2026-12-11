"use client";

import type { ReactNode } from "react";
import { OctagonAlert } from "lucide-react";
import { brandCssVars, FALLBACK_BRAND } from "@/lib/brand";
import { ForcedBrand, useBrand } from "@/lib/brand-store";
import { Logo } from "./Logo";

export const inputCls =
  "min-h-control w-full rounded-control border border-hairline-strong bg-surface-2 px-3 text-[16px] text-fg placeholder:text-subtle focus:border-accent-ink focus:outline-none focus:ring-1 focus:ring-accent-ink md:text-body";
export const primaryBtn =
  "inline-flex min-h-control w-full items-center justify-center rounded-control bg-accent px-4 text-body font-medium text-on-accent transition-colors hover:brightness-110 disabled:pointer-events-none disabled:opacity-50";
export const linkBtn =
  "inline-flex min-h-11 items-center justify-center px-2 text-small font-medium text-accent-ink underline-offset-4 hover:underline";

/**
 * Cadre commun des écrans de connexion : logo et nom, titre, contenu dans une carte étroite centrée.
 * Par défaut NEUTRE (identité de l'app, aucun resto n'a de place à part) ; `neutral={false}` garde l'identité déjà imposée par l'espace
 * (l'entrée du super admin).
 */
export function AuthShell({ title, hint, children, footer, neutral = true }: { title: string; hint?: string; children: ReactNode; footer?: ReactNode; neutral?: boolean }) {
  const inner = <Frame title={title} hint={hint} footer={footer}>{children}</Frame>;
  if (!neutral) return inner;
  return (
    <ForcedBrand value={FALLBACK_BRAND}>
      <div className="neutral-brand" style={brandCssVars(FALLBACK_BRAND) as React.CSSProperties}>{inner}</div>
    </ForcedBrand>
  );
}

function Frame({ title, hint, children, footer }: { title: string; hint?: string; children: ReactNode; footer?: ReactNode }) {
  const brand = useBrand();
  return (
    <div className="flex min-h-[calc(100dvh-2rem)] flex-col items-center justify-center py-6">
      <div className="w-full max-w-[400px]">
        <div className="mb-8 flex items-center justify-center gap-3">
          <Logo height={32} />
          <span className="text-heading font-semibold text-fg">{brand.nom}</span>
        </div>
        <div className="rounded-card border border-hairline bg-surface p-5 sm:p-6">
          <h1 className="text-title font-semibold text-fg">{title}</h1>
          {hint && <p className="mt-1 text-small text-muted">{hint}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-4 flex flex-col items-center gap-0.5">{footer}</div>}
      </div>
    </div>
  );
}

export function ErrorMessage({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-3 flex items-start gap-2 rounded-control border border-danger/30 bg-danger/10 px-3 py-2.5 text-small text-fg">
      <OctagonAlert aria-hidden size={18} strokeWidth={1.5} className="mt-px shrink-0 text-danger" />
      <span>{message}</span>
    </p>
  );
}
