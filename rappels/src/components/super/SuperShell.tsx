"use client";

import { Building2, LayoutDashboard, LogOut, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { ThemeButton } from "@/components/ThemeButton";
import { Icon, IconButton } from "@/components/ui";
import { leave, reloadTo } from "@/lib/super-data";

type Item = { href: string; label: string; short: string; icon: LucideIcon; exact?: boolean };
const ITEMS: Item[] = [
  { href: "/super", label: "Tableau de bord", short: "Accueil", icon: LayoutDashboard, exact: true },
  { href: "/super/restos", label: "Restos", short: "Restos", icon: Building2 },
  { href: "/super/comptes", label: "Comptes", short: "Comptes", icon: Users },
  { href: "/super/securite", label: "Sécurité et journal", short: "Sécurité", icon: ShieldCheck },
];
const isOn = (pathname: string, it: Item) => (it.exact ? pathname === it.href : pathname === it.href || pathname.startsWith(`${it.href}/`));

/**
 * Coque de l'espace super admin : barre latérale fixe sur PC (≥ 1024 px), en-tête compact et barre du bas sur téléphone et tablette.
 * « Sortir » coupe la session côté base, puis recharge la page d'entrée.
 */
export function SuperShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  async function sortir() {
    if (busy) return;
    setBusy(true);
    await leave();
    reloadTo("/super/entree"); // rechargement complet : plus rien de la session en mémoire
  }
  return (
    <div className="min-h-dvh">
      <aside aria-label="Menu super admin" className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-hairline bg-surface lg:flex">
        <div className="flex h-14 items-center gap-3 border-b border-hairline px-4">
          <Logo height={32} />
          <span className="text-body font-semibold text-fg">Super admin</span>
        </div>
        <nav aria-label="Espace super admin" className="flex-1 overflow-y-auto px-2.5 py-3">
          <ul className="space-y-0.5">
            {ITEMS.map((it) => {
              const on = isOn(pathname, it);
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    aria-current={on ? "page" : undefined}
                    className={`relative flex min-h-control items-center gap-3 rounded-control px-2.5 text-body font-medium transition-colors duration-[var(--dur-fast)] ${on ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
                  >
                    {on && <span aria-hidden className="absolute -left-2.5 bottom-2 top-2 w-0.5 rounded-full bg-accent" />}
                    <Icon icon={it.icon} size={20} className={on ? "text-accent-ink" : ""} />
                    {it.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex items-center gap-1 border-t border-hairline p-2.5">
          <button
            type="button"
            onClick={() => void sortir()}
            disabled={busy}
            className="flex min-h-control flex-1 items-center gap-3 rounded-control px-2.5 text-body font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
          >
            <Icon icon={LogOut} size={20} />
            Sortir
          </button>
          <ThemeButton />
        </div>
      </aside>

      <header className="pt-safe sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-hairline bg-bg/95 px-4 backdrop-blur lg:hidden">
        <Logo height={30} />
        <span className="min-w-0 flex-1 text-body font-semibold text-fg">Super admin</span>
        <ThemeButton />
        <IconButton icon={LogOut} label="Sortir" disabled={busy} onClick={() => void sortir()} />
      </header>

      <main className="lg:pl-60">
        <div key={pathname} className="page-enter mx-auto w-full max-w-[1240px] px-4 pb-28 pt-6 md:px-6 lg:px-8 lg:pb-12 lg:pt-8">{children}</div>
      </main>

      <nav aria-label="Espace super admin" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-bg/95 backdrop-blur lg:hidden">
        <ul className="mx-auto flex max-w-[640px]">
          {ITEMS.map((it) => {
            const on = isOn(pathname, it);
            return (
              <li key={it.href} className="relative flex-1">
                {on && <span aria-hidden className="absolute inset-x-0 top-0 flex justify-center"><span className="h-0.5 w-10 rounded-full bg-accent" /></span>}
                <Link
                  href={it.href}
                  aria-current={on ? "page" : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 pt-1 text-caption font-medium ${on ? "text-fg" : "text-subtle"}`}
                >
                  <Icon icon={it.icon} size={22} className={on ? "text-accent-ink" : ""} />
                  {it.short}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
