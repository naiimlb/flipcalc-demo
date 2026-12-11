"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeButton } from "@/components/ThemeButton";
import { Icon, IconButton } from "@/components/ui";
import { useBrand } from "@/lib/brand-store";
import { useAppState } from "@/lib/store";

/** Barre du haut (tablette et PC) : recherche globale (Ctrl K), thème, compte. */
export function Topbar({ onSearch }: { onSearch: () => void }) {
  const app = useAppState();
  const initial = (app?.profile.prenom ?? "?").trim().charAt(0).toUpperCase() || "?";
  return (
    <div className="sticky top-0 z-20 hidden h-14 items-center gap-3 border-b border-hairline bg-bg/85 px-6 backdrop-blur md:flex lg:px-8">
      <button
        type="button"
        onClick={onSearch}
        aria-label="Rechercher (Ctrl K)"
        className="flex h-control w-full max-w-md items-center gap-2 rounded-control border border-hairline bg-surface px-3 text-body text-subtle transition-colors hover:border-hairline-strong"
      >
        <Icon icon={Search} />
        <span className="flex-1 text-left">Rechercher…</span>
        <kbd className="rounded border border-hairline px-1.5 py-0.5 text-caption text-subtle">Ctrl K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-1">
        <ThemeButton />
        <Link href="/reglages" aria-label={`Mon compte : ${app?.profile.prenom ?? ""}`} title="Mon compte" className="flex size-[var(--control-h)] items-center justify-center rounded-full border border-hairline-strong bg-surface-2 text-small font-semibold text-fg">
          {initial}
        </Link>
      </div>
    </div>
  );
}

/** En-tête compact du téléphone : le resto, la recherche, le thème. */
export function MobileHeader({ onSearch }: { onSearch: () => void }) {
  const brand = useBrand();
  return (
    <div className="mb-4 flex items-center justify-between md:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <Logo height={28} />
        <span className="min-w-0 break-words text-body font-semibold leading-tight text-fg">{brand.nom}</span>
      </div>
      <div className="flex items-center">
        <IconButton icon={Search} label="Rechercher" onClick={onSearch} />
        <ThemeButton />
      </div>
    </div>
  );
}
