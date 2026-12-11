"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { leave, reloadTo } from "@/lib/super-data";

const TABS = [
  { href: "/super", label: "Accueil", exact: true },
  { href: "/super/restos", label: "Restos", exact: false },
  { href: "/super/securite", label: "Sécurité", exact: false },
];

/** Barre commune de l'espace super admin : trois rubriques et le bouton « Sortir » (coupe la session côté base). */
export default function SuperLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  async function sortir() {
    setBusy(true);
    await leave();
    reloadTo("/super/entree"); // rechargement complet : plus rien de la session en mémoire
  }
  return (
    <>
      <nav aria-label="Espace super admin" className="mb-4 flex flex-wrap items-center gap-1.5">
        {TABS.map((t) => {
          const on = t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 text-sm font-bold ${on ? "bg-pink text-white" : "border-2 border-line bg-white text-ink"}`}>
              {t.label}
            </Link>
          );
        })}
        <button type="button" onClick={() => void sortir()} disabled={busy} className="ml-auto min-h-11 shrink-0 rounded-full border-2 border-pink bg-white px-3.5 text-sm font-bold text-pink-deep disabled:opacity-40">Sortir</button>
      </nav>
      {children}
    </>
  );
}
