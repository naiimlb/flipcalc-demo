"use client";

import Link from "next/link";
import { ChevronRight, Package } from "lucide-react";
import { useStockInfo } from "@/lib/stock-data";
import { useAppState } from "@/lib/store";

/** Raccourci vers le stock sur l'accueil : visible seulement si le module est allumé pour ce resto. */
export function StockEntry() {
  const app = useAppState();
  const info = useStockInfo(app?.profile.restoId);
  if (!info?.actif) return null;
  const manager = app?.profile.role === "responsable";
  return (
    <Link href="/stock" className="group mb-4 flex min-h-16 items-center gap-3 rounded-card border border-hairline bg-surface p-4 transition-colors hover:bg-surface-2">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted">
        <Package size={20} strokeWidth={1.5} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium text-fg">Stock</span>
        <span className="block text-small text-muted">{manager ? "Inventaire, commandes, fournisseurs." : "Compter le stock."}</span>
      </span>
      <ChevronRight aria-hidden size={18} strokeWidth={1.5} className="text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
