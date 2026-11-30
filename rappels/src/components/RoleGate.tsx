"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/Skeleton";
import { useAppState } from "@/lib/store";
import type { Role } from "@/lib/types";

/**
 * Affiche l'écran seulement pour le bon rôle. (La base et les routes serveur refusent de toute façon : ceci ne sert qu'à
 * ne pas montrer un écran inutilisable.)
 */
export function RoleGate({ role, children }: { role: Role; children: ReactNode }) {
  const app = useAppState();
  if (!app) return <Skeleton />;
  if (app.profile.role !== role) {
    return (
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">{role === "responsable" ? "Page réservée au responsable" : "Page réservée aux caissiers"}</p>
        <p className="mt-2 text-sm text-mute">{role === "responsable" ? "Seul le responsable gère les tâches et suit le service." : "Cet écran sert aux caissiers."}</p>
        <Link href="/" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour</Link>
      </div>
    );
  }
  return <>{children}</>;
}

export const ManagerOnly = ({ children }: { children: ReactNode }) => <RoleGate role="responsable">{children}</RoleGate>;
export const CashierOnly = ({ children }: { children: ReactNode }) => <RoleGate role="caissier">{children}</RoleGate>;
