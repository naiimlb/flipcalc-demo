"use client";

import { StockGate } from "@/components/stock/Gate";
import { Produits } from "@/components/stock/Produits";

export default function ProduitsPage() {
  return <StockGate title="Produits" active="/stock/produits" managerOnly>{(info) => <Produits zones={info.zones} />}</StockGate>;
}
