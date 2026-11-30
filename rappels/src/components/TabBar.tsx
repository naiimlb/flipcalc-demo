"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAppState } from "@/lib/store";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const T_TODAY = { href: "/", label: "Aujourd'hui", icon: icon(<><path d="M9 11l3 3 8-8" /><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" /></>) };
const T_WEEK = { href: "/semaine", label: "Semaine", icon: icon(<><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M3 10h18M8 2v4M16 2v4" /></>) };
const T_CASH = { href: "/caisse", label: "Caisse", icon: icon(<><rect x="5" y="2.5" width="14" height="19" rx="3" /><path d="M8.5 7h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" /></>) };
const T_PLAN = { href: "/planning", label: "Planning", icon: icon(<><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M3 10h18M8 2v4M16 2v4M8 15l2.5 2.5L16 13" /></>) };
const T_SETTINGS = { href: "/reglages", label: "Réglages", icon: icon(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>) };

// Caissier : ses tâches, la semaine, la caisse, SON planning.
const CASHIER_TABS = [T_TODAY, T_WEEK, T_CASH, T_PLAN, T_SETTINGS];
// Responsable : le suivi du service, les tâches (lui seul les gère), le planning de l'équipe, la caisse, le mode test.
// (L'accès est AUSSI refusé côté serveur et par la base : cacher un bouton ne protège rien.)
const MANAGER_TABS = [
  { ...T_TODAY, label: "Suivi" },
  { href: "/taches", label: "Tâches", icon: icon(<><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" /></>) },
  { href: "/equipe", label: "Équipe", icon: icon(<><circle cx="9" cy="8" r="3.2" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.5A6 6 0 0 1 21 20" /></>) },
  T_CASH,
  { href: "/test", label: "Test", icon: icon(<><path d="M9 3h6M10 3v6.5L4.6 19a1.5 1.5 0 0 0 1.3 2.2h12.2a1.5 1.5 0 0 0 1.3-2.2L14 9.5V3" /><path d="M7.5 15h9" /></>) },
  T_SETTINGS,
];

export function TabBar() {
  const pathname = usePathname();
  const isManager = useAppState()?.profile.role === "responsable";
  const tabs = isManager ? MANAGER_TABS : CASHIER_TABS;
  if (["/tache", "/taches/"].some((p) => pathname === p || pathname.startsWith(p.endsWith("/") ? p : `${p}/`))) return null; // les formulaires ont leur propre en-tête
  const activeIndex = tabs.findIndex((t) => (t.href === "/" ? pathname === "/" : pathname.startsWith(t.href)));
  return (
    <nav
      aria-label="Navigation"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur"
    >
      <ul className="relative mx-auto flex max-w-[430px]">
        {/* Indicateur d'onglet actif : il GLISSE d'un onglet à l'autre (transform uniquement). */}
        <li aria-hidden className="pointer-events-none absolute left-0 top-1.5 flex h-[34px] justify-center" style={{ width: `${100 / tabs.length}%`, transform: `translateX(${Math.max(activeIndex, 0) * 100}%)`, opacity: activeIndex < 0 ? 0 : 1, transition: "transform var(--dur-slow) var(--ease-out), opacity var(--dur-fast) linear" }}>
          <span className="h-full w-[3.5rem] rounded-full bg-pink-soft" />
        </li>
        {tabs.map((t, i) => {
          const active = i === activeIndex;
          return (
            <li key={t.href} className="relative flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 pt-1.5 text-[10.5px] font-bold transition-colors duration-[var(--dur-base)] ${active ? "text-pink-deep" : "text-mute"}`}
              >
                <span className="px-3.5 py-0.5">{t.icon}</span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
