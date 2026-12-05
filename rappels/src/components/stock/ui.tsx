import type { ReactNode } from "react";

export const card = "rounded-3xl bg-white p-4 shadow-card";
export const field = "min-h-12 w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold focus:border-pink";
export const label = "mb-1.5 mt-3 block text-sm font-semibold text-mute";
export const primaryBtn = "min-h-12 w-full rounded-full bg-pink px-5 text-base font-extrabold text-white shadow-pop disabled:opacity-40 disabled:shadow-none";
export const ghostBtn = "min-h-11 rounded-full border-2 border-pink bg-white px-4 text-[15px] font-bold text-pink-deep disabled:opacity-40";
export const smallBtn = "min-h-11 rounded-full border-2 border-line bg-white px-4 text-[15px] font-bold disabled:opacity-40";
export const chip = (on: boolean) => `min-h-11 shrink-0 rounded-full border-2 px-4 text-[15px] font-bold ${on ? "border-pink bg-pink text-white" : "border-line bg-white"}`;

export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className={`${card} text-center`}>
    <p className="text-lg font-extrabold">{title}</p>
    <p className="mt-1 text-sm text-mute">{text}</p>
    {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
  </div>
);
export const ErrorLine = ({ text }: { text: string }) => (text ? <p role="alert" className="mt-3 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{text}</p> : null);

export const ETAT: Record<"rupture" | "bas" | "ok", { cls: string; text: string }> = {
  rupture: { cls: "bg-ink text-white", text: "Rupture" },
  bas: { cls: "bg-pink-soft text-pink-deep", text: "À commander" },
  ok: { cls: "bg-canvas text-mute", text: "OK" },
};
