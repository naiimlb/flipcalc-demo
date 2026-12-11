"use client";

import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/Skeleton";
import { ButtonLink, EmptyState } from "@/components/ui";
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
      <div className="max-w-[720px]">
        <EmptyState
          icon={Lock}
          title={role === "responsable" ? "Page réservée au responsable" : "Page réservée aux caissiers"}
          text={role === "responsable" ? "Seul le responsable gère les tâches et suit le service." : "Cet écran sert aux caissiers."}
        >
          <ButtonLink href="/" variant="primary">Retour</ButtonLink>
        </EmptyState>
      </div>
    );
  }
  return <>{children}</>;
}

export const ManagerOnly = ({ children }: { children: ReactNode }) => <RoleGate role="responsable">{children}</RoleGate>;
export const CashierOnly = ({ children }: { children: ReactNode }) => <RoleGate role="caissier">{children}</RoleGate>;
