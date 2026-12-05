"use client";

import type { ReactNode } from "react";

export const card = "rounded-3xl bg-white p-4 shadow-card";
export const h2 = "h-street mb-1 text-xl";
export const hint = "mb-3 text-sm text-mute";
export const label = "mb-1.5 mt-3 block text-sm font-semibold text-mute";
export const field = "min-h-12 w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold focus:border-pink";
export const primaryBtn = "min-h-12 w-full rounded-full bg-pink text-base font-extrabold text-white shadow-pop disabled:opacity-40 disabled:shadow-none";
export const ghostBtn = "min-h-11 rounded-full border-2 border-pink bg-white px-4 text-[15px] font-bold text-pink-deep disabled:opacity-40";

export function Section({ title, hint: sub, children, id }: { title: string; hint?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={card} aria-label={title}>
      <h2 className={h2}>{title}</h2>
      {sub && <p className={hint}>{sub}</p>}
      {children}
    </section>
  );
}

export const ErrorLine = ({ text }: { text: string }) => (text ? <p role="alert" className="mt-3 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{text}</p> : null);
