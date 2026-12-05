"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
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
    <nav aria-label="Stock" className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
      {links.map((l) => (
        <Link key={l.href} href={l.href} aria-current={l.href === active ? "page" : undefined} className={`flex min-h-11 shrink-0 items-center rounded-full border-2 px-4 text-[15px] font-bold ${l.href === active ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Enveloppe des écrans du stock : vérifie que le module est allumé pour CE resto (sinon explique), et selon le rôle (managerOnly).
 * (La base refuse de toute façon : ceci évite seulement de montrer un écran inutilisable.)
 */
export function StockGate({ title, active, managerOnly, children }: { title: string; active: string; managerOnly?: boolean; children: (info: StockInfo, manager: boolean) => ReactNode }) {
  const app = useAppState();
  const info = useStockInfo(app?.profile.restoId);
  if (!app || !info) return <Skeleton />;
  const manager = app.profile.role === "responsable";
  if (!info.actif) {
    return (
      <>
        <Header title="Stock" />
        <div className="rounded-3xl bg-white p-5 text-center shadow-card">
          <p className="text-xl font-extrabold">Le stock n&apos;est pas activé</p>
          <p className="mt-2 text-sm text-mute">{manager ? "Active le module stock dans l'administration du resto." : "Demande à ton responsable de l'activer."}</p>
          {manager && <Link href="/admin" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">⚙️ Administration</Link>}
        </div>
      </>
    );
  }
  if (managerOnly && !manager) {
    return (
      <>
        <Header title={title} />
        <div className="rounded-3xl bg-white p-5 text-center shadow-card">
          <p className="text-xl font-extrabold">Page réservée au responsable</p>
          <Link href="/stock" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour à l&apos;inventaire</Link>
        </div>
      </>
    );
  }
  return (
    <>
      <Header title={title} />
      <Nav manager={manager} active={active} />
      {children(info, manager)}
    </>
  );
}
