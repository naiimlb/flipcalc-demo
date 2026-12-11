"use client";

import type { ReactNode } from "react";
import { SuperShell } from "@/components/super/SuperShell";

/** Espace super admin : sa propre coque (barre latérale sur PC, barre du bas sur téléphone), indépendante de celle des restos. */
export default function SuperLayout({ children }: { children: ReactNode }) {
  return <SuperShell>{children}</SuperShell>;
}
