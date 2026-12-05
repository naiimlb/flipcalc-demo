"use client";

import { StockGate } from "@/components/stock/Gate";
import { Inventaire } from "@/components/stock/Inventaire";

/** Stock : l'inventaire (tout le monde compte), puis la commande, l'historique et le catalogue pour le responsable. */
export default function StockPage() {
  return <StockGate title="Stock" active="/stock">{(info, manager) => <Inventaire zones={info.zones} manager={manager} />}</StockGate>;
}
