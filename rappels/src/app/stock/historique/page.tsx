"use client";

import { StockGate } from "@/components/stock/Gate";
import { Historique } from "@/components/stock/Historique";

export default function HistoriquePage() {
  return <StockGate title="Historique" active="/stock/historique" managerOnly>{() => <Historique />}</StockGate>;
}
