"use client";

import { Calculator, CalendarDays, LayoutGrid, ListChecks, Settings, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui";
import { useAppState } from "@/lib/store";

type Tab = { href: string; label: string; icon: LucideIcon; match?: string[] };
const T_TODAY: Tab = { href: "/", label: "Aujourd'hui", icon: ListChecks };
const T_CASH: Tab = { href: "/caisse", label: "Caisse", icon: Calculator };
const T_PLAN: Tab = { href: "/planning", label: "Planning", icon: CalendarDays };
const T_SETTINGS: Tab = { href: "/reglages", label: "Réglages", icon: Settings };

const T_PAY: Tab = { href: "/paie", label: "Paie", icon: Wallet };
const T_MANAGE: Tab = { href: "/gestion", label: "Gestion", match: ["/gestion", "/taches", "/tache", "/missions", "/membres", "/equipe", "/suivi", "/test", "/planning", "/semaine", "/stock"], icon: LayoutGrid };

// 5 onglets au plus pour tout le monde.
// Caissier : ses tâches, la caisse, SON planning (la semaine s'y ouvre), sa paie.
const CASHIER_TABS: Tab[] = [T_TODAY, T_CASH, T_PLAN, T_PAY, T_SETTINGS];
// Responsable : l'accueil (ses tâches + le suivi du service), « Gestion » (tâches, planning de l'équipe, suivi, mode test, son planning),
// la caisse et SA paie, qui reste à un toucher. (L'accès est AUSSI refusé côté serveur et par la base : cacher un bouton ne protège rien.)
const MANAGER_TABS: Tab[] = [{ ...T_TODAY, label: "Accueil" }, T_MANAGE, T_CASH, T_PAY, T_SETTINGS];

const COURSES_AUTRES = ["comptes-rendus", "depenses", "journal", "magasins"];
/** /courses, /courses/<magasin> et /courses/<magasin>/magasin : l'écran de courses lui-même (pas les résumés, dépenses, journal, magasins). */
export function isEcranCourses(pathname: string): boolean {
  const m = /^\/courses(?:\/([^/]+)(?:\/magasin)?)?\/?$/.exec(pathname);
  return !!m && !(m[1] && COURSES_AUTRES.includes(m[1]));
}

/** Barre du bas du téléphone (cachée dès la tablette : la barre latérale prend le relais). */
export function TabBar() {
  const pathname = usePathname();
  const isManager = useAppState()?.profile.role === "responsable";
  const tabs = isManager ? MANAGER_TABS : CASHIER_TABS;
  if (isEcranCourses(pathname)) return null; // l'écran Courses pose sa propre barre d'action en bas
  if (["/tache", "/taches/", "/mission", "/missions"].some((p) => pathname === p || pathname.startsWith(p.endsWith("/") ? p : `${p}/`))) return null; // les formulaires ont leur propre en-tête
  const isActive = (t: (typeof tabs)[number]) => {
    if (t.href === "/") return pathname === "/";
    const prefixes = t.match ?? [t.href];
    return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  };
  const activeIndex = tabs.findIndex(isActive);
  return (
    <nav aria-label="Navigation" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-bg/95 backdrop-blur md:hidden">
      <ul className="relative mx-auto flex max-w-[640px]">
        {/* Repère de l'onglet actif : un trait fin qui GLISSE d'un onglet à l'autre (transform uniquement). */}
        <li aria-hidden className="pointer-events-none absolute left-0 top-0 flex h-0.5 justify-center" style={{ width: `${100 / tabs.length}%`, transform: `translateX(${Math.max(activeIndex, 0) * 100}%)`, opacity: activeIndex < 0 ? 0 : 1, transition: "transform var(--dur-slow) var(--ease-out), opacity var(--dur-fast) linear" }}>
          <span className="h-full w-10 rounded-full bg-accent" />
        </li>
        {tabs.map((t, i) => {
          const active = i === activeIndex;
          return (
            <li key={t.href} className="relative flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 pt-1 text-caption font-medium transition-colors duration-[var(--dur-base)] ${active ? "text-fg" : "text-subtle"}`}
              >
                <Icon icon={t.icon} size={22} className={active ? "text-accent-ink" : ""} />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
