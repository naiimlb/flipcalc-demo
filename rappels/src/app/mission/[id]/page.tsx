"use client";

import { Bell, BellOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { Button, Card, Icon, PageHeader } from "@/components/ui";
import { fetchMission } from "@/lib/mission-data";
import type { Mission } from "@/lib/missions";

const TEST_MISSION: Mission = { id: "test", title: "Tour de table", description: "Passe voir chaque table.\nCeci est un rappel de test : rien n'est enregistré.", days: [0, 1, 2, 3, 4, 5, 6], team: "both", mode: "times", times: [], paused: false };

/**
 * Ce que la notification d'une mission ouvre : le titre, les consignes, et un seul bouton « OK ».
 * Rien n'est enregistré (ni fait, ni non fait) : une mission n'est qu'un rappel.
 */
export default function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [mission, setMission] = useState<Mission | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (id === "test") return; // rappel de test du mode test : aucune mission en base
    let alive = true;
    fetchMission(id).then(
      (m) => alive && setMission(m),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const shown: Mission | null | undefined = id === "test" ? TEST_MISSION : mission;
  const close = () => (window.history.length > 1 ? router.back() : router.replace("/"));
  if (shown === undefined && !failed) return <Skeleton />;

  return (
    <div className="max-w-[640px]">
      <PageHeader title="Mission" />
      <Card>
        {shown ? (
          <>
            <span className="flex size-10 items-center justify-center rounded-control border border-hairline bg-surface-2 text-accent-ink"><Icon icon={Bell} size={20} /></span>
            <h2 className="mt-3 text-title font-semibold text-fg">{shown.title}</h2>
            {shown.description ? (
              <p className="mt-3 whitespace-pre-line text-body text-fg">{shown.description}</p>
            ) : (
              <p className="mt-3 text-body text-muted">Pas de consigne particulière.</p>
            )}
          </>
        ) : (
          <>
            <span className="flex size-10 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted"><Icon icon={BellOff} size={20} /></span>
            <h2 className="mt-3 text-heading font-semibold text-fg">{failed ? "Mission indisponible" : "Cette mission n'est plus active"}</h2>
            <p className="mt-1 text-body text-muted">{failed ? "Vérifie ta connexion." : "Elle a été supprimée ou ne te concerne plus."}</p>
          </>
        )}
        <Button variant="primary" full onClick={close} className="mt-6 !min-h-12">OK</Button>
      </Card>
    </div>
  );
}
