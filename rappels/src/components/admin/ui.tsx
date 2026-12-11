"use client";

import type { ReactNode } from "react";
import { buttonClass, inputClass } from "@/components/ui";

export const card = "rounded-card border border-hairline bg-surface p-4 md:p-5";
export const h2 = "mb-1 text-heading font-semibold text-fg";
export const hint = "mb-3 text-small text-muted";
export const label = "mb-1.5 mt-3 block text-small font-medium text-muted";
export const field = inputClass;
export const primaryBtn = buttonClass("primary", true);
export const ghostBtn = buttonClass("secondary");

export function Section({ title, hint: sub, children, id }: { title: string; hint?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={card} aria-label={title}>
      <h2 className={h2}>{title}</h2>
      {sub && <p className={hint}>{sub}</p>}
      {children}
    </section>
  );
}

export const ErrorLine = ({ text }: { text: string }) => (text ? <p role="alert" className="mt-3 rounded-control border border-danger/30 bg-danger/10 px-3 py-2.5 text-small text-fg">{text}</p> : null);
