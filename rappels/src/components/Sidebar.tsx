"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Icon } from "@/components/ui";
import { isActivePath, navGroups } from "@/components/nav";
import { useBrand } from "@/lib/brand-store";
import { toggleSidebar } from "@/lib/sidebar";
import { useCoursesInfo } from "@/lib/courses-data";
import { useStockInfo } from "@/lib/stock-data";
import { useAppState } from "@/lib/store";

/**
 * Barre latérale (tablette et PC) : rail d'icônes (64 px) ou ouverte (240 px). Les libellés (.sb-label) et la largeur suivent
 * l'attribut data-sb de .app-shell : aucun saut d'affichage au chargement.
 */
export function Sidebar() {
  const pathname = usePathname();
  const app = useAppState();
  const brand = useBrand();
  const stock = useStockInfo(app?.profile.restoId);
  const courses = useCoursesInfo(app?.profile.restoId);
  if (!app) return null;
  const groups = navGroups(app.profile.role, stock?.actif === true, courses?.actif === true);
  return (
    <aside aria-label="Menu principal" className="fixed inset-y-0 left-0 z-30 hidden w-[var(--sidebar-w)] flex-col border-r border-hairline bg-surface md:flex">
      <div className="flex h-14 items-center gap-3 border-b border-hairline px-3.5">
        <Logo height={32} />
        <span className="sb-label min-w-0 break-words text-body font-semibold leading-tight text-fg">{brand.nom}</span>
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3">
        {groups.map((g, gi) => (
          <div key={g.title} className={gi > 0 ? "mt-5" : ""}>
            <p className="sb-label mb-1 px-2 text-caption font-medium uppercase tracking-wider text-subtle">{g.title}</p>
            {gi > 0 && <div aria-hidden className="sb-rail-only mx-2 mb-2 h-px bg-hairline" />}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = isActivePath(pathname, it);
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      title={it.label}
                      aria-current={active ? "page" : undefined}
                      className={`relative flex min-h-control items-center gap-3 rounded-control px-2.5 text-body font-medium transition-colors duration-[var(--dur-fast)] ${active ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
                    >
                      {active && <span aria-hidden className="absolute -left-2.5 top-2 bottom-2 w-0.5 rounded-full bg-accent" />}
                      <Icon icon={it.icon} size={20} className={active ? "text-accent-ink" : ""} />
                      <span className="sb-label min-w-0 break-words leading-tight">{it.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-hairline p-2.5">
        <button
          type="button"
          onClick={toggleSidebar}
          title="Replier ou ouvrir le menu"
          aria-label="Replier ou ouvrir le menu"
          className="flex min-h-control w-full items-center gap-3 rounded-control px-2.5 text-body font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <Icon icon={PanelLeftClose} size={20} className="sb-label" />
          <Icon icon={PanelLeftOpen} size={20} className="sb-rail-only" />
          <span className="sb-label">Replier</span>
        </button>
      </div>
    </aside>
  );
}
