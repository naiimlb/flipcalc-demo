"use client";

import { Fournisseurs } from "@/components/stock/Fournisseurs";
import { StockGate } from "@/components/stock/Gate";

export default function FournisseursPage() {
  return <StockGate title="Fournisseurs" active="/stock/fournisseurs" managerOnly>{() => <Fournisseurs />}</StockGate>;
}
