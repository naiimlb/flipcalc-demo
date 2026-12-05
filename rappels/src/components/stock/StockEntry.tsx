"use client";

import Link from "next/link";
import { useStockInfo } from "@/lib/stock-data";
import { useAppState } from "@/lib/store";

/** Raccourci vers le stock sur l'accueil : visible seulement si le module est allumé pour ce resto. */
export function StockEntry() {
  const app = useAppState();
  const info = useStockInfo(app?.profile.restoId);
  if (!info?.actif) return null;
  const manager = app?.profile.role === "responsable";
  return (
    <Link href="/stock" className="mb-5 flex min-h-16 items-center gap-4 rounded-3xl bg-white p-4 shadow-card">
      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-pink-soft text-2xl">📦</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-extrabold leading-snug">Stock</span>
        <span className="block text-[13px] font-medium text-mute">{manager ? "Inventaire, commandes, fournisseurs." : "Compter le stock."}</span>
      </span>
      <span aria-hidden className="text-2xl font-extrabold text-pink">›</span>
    </Link>
  );
}
