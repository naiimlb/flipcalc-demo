"use client";

import { Commande } from "@/components/stock/Commande";
import { StockGate } from "@/components/stock/Gate";

export default function CommandePage() {
  return <StockGate title="Commande" active="/stock/commande" managerOnly>{() => <Commande />}</StockGate>;
}
