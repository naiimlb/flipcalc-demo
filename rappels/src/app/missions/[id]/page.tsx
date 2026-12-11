"use client";

import { SearchX } from "lucide-react";
import { use } from "react";
import { MissionForm } from "@/components/MissionForm";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { ButtonLink, EmptyState } from "@/components/ui";
import { useMissions } from "@/lib/use-missions";

export default function EditMissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { missions, failed } = useMissions();
  return (
    <ManagerOnly>
      {missions === null && !failed ? (
        <Skeleton />
      ) : (
        (() => {
          const mission = missions?.find((m) => m.id === id);
          if (!mission) {
            return (
              <div className="max-w-[720px]">
                <EmptyState icon={SearchX} title={failed ? "Impossible de charger la mission." : "Mission introuvable"} text={failed ? "Vérifie ta connexion." : "Elle a peut-être été supprimée."}>
                  <ButtonLink href="/taches?v=missions" variant="primary">Retour</ButtonLink>
                </EmptyState>
              </div>
            );
          }
          return <MissionForm key={mission.id} initial={mission} />;
        })()
      )}
    </ManagerOnly>
  );
}
