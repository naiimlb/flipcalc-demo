"use client";

import { useEffect, type ReactNode } from "react";
import { BrandContext, syncBrand } from "@/lib/brand-store";
import type { Brand } from "@/lib/brand";
import { useAppState } from "@/lib/store";

/** Fournit la marque lue par le serveur, puis la remplace par celle du resto actif dès que la personne est connectée. */
export function BrandRoot({ initial, children }: { initial: Brand; children: ReactNode }) {
  const restoId = useAppState()?.profile.restoId ?? null;
  useEffect(() => {
    if (restoId) void syncBrand(restoId).catch(() => undefined);
  }, [restoId]);
  return <BrandContext.Provider value={initial}>{children}</BrandContext.Provider>;
}
