"use client";

import type { ReactNode } from "react";
import { SUPER_BRAND } from "@/lib/brand";
import { ForcedBrand } from "@/lib/brand-store";

/** L'espace super admin a sa propre identité : jamais le logo, le nom ni les couleurs d'un resto (même mémorisés sur ce téléphone). */
export default function SuperRootLayout({ children }: { children: ReactNode }) {
  return <ForcedBrand value={SUPER_BRAND}>{children}</ForcedBrand>;
}
