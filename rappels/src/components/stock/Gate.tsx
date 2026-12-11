"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Package, Settings } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { useStockInfo, type StockInfo } from "@/lib/stock-data";
import { useAppState } from "@/lib/store";

const LINKS = [
  { href: "/stock", label: "Inventaire", manager: false },
  { href: "/stock/commande", label: "Commande", manager: true },
  { href: "/stock/historique", label: "Historique", manager: true },
  { href: "/stock/produits", label: "Produits", manager: true },
  { href: "/stock/fournisseurs", label: "Fournisseurs", manager: true },
] as const;

/** Barre de navigation du module : le caissier n'a que l'inventaire, le responsable a tout. */
function Nav({ manager, active }: { manager: boolean; active: string }) {
  const links = LINKS.filter((l) => manager || !l.manager);
  if (links.length < 2) return null;
  return (
    <nav aria-label="Stock" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-hairline px-4 md:mx-0 md:px-0">
      {links.map((l) => {
        const on = l.href === active;
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={on ? "page" : undefined}
            className={`-mb-px flex min-h-control shrink-0 items-center border-b-2 px-3 text-body transition-colors ${on ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Enveloppe des écrans du stock : vérifie que le module est allumé pour CE resto (sinon explique), et selon le rôle (managerOnly).
 * (La base refuse de toute façon : ceci évite seulement de montrer un écran inutilisable.)
 */
export function StockGate({ title, active, managerOnly, subtitle, children }: { title: string; active: string; managerOnly?: boolean; subtitle?: string; children: (info: StockInfo, manager: boolean) => ReactNode }) {
  const app = useAppState();
  const info = useStockInfo(app?.profile.restoId);
  if (!app || !info) return <Skeleton />;
  const manager = app.profile.role === "responsable";
  if (!info.actif) {
    return (
      <>
        <PageHeader title="Stock" />
        <EmptyState icon={Package} title="Le stock n'est pas activé" text={manager ? "Active le module stock dans l'administration du resto." : "Demande à ton responsable de l'activer."}>
          {manager && <ButtonLink href="/admin" variant="primary" icon={Settings}>Administration</ButtonLink>}
        </EmptyState>
      </>
    );
  }
  if (managerOnly && !manager) {
    return (
      <>
        <PageHeader title={title} />
        <EmptyState icon={Package} title="Page réservée au responsable">
          <ButtonLink href="/stock" variant="primary">Retour à l&apos;inventaire</ButtonLink>
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Nav manager={manager} active={active} />
      {children(info, manager)}
    </>
  );
}
