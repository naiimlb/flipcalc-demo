"use client";

import Link from "next/link";
import { use } from "react";
import { MissionForm } from "@/components/MissionForm";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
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
              <div className="pt-6 text-center">
                <p className="text-xl font-extrabold">{failed ? "Impossible de charger la mission." : "Mission introuvable 🤷"}</p>
                <Link href="/taches?v=missions" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour</Link>
              </div>
            );
          }
          return <MissionForm key={mission.id} initial={mission} />;
        })()
      )}
    </ManagerOnly>
  );
}
