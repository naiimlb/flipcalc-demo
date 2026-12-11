"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Alert, Button, Card, CardHeader, Chip } from "@/components/ui";
import { JoinResto } from "@/components/JoinResto";
import { useAppState } from "@/lib/store";
import { myRestaurants, switchResto, type MyResto } from "@/lib/team-admin";

/** Réglages → « Mon restaurant » : le resto actif, passer à un autre resto dont on est membre, en rejoindre un avec un code. */
export function MyRestoCard() {
  const app = useAppState();
  const [list, setList] = useState<MyResto[] | null>(null);
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    myRestaurants().then((l) => alive && setList(l), () => alive && setList([]));
    return () => {
      alive = false;
    };
  }, []);

  async function pick(id: string) {
    setBusy(true);
    setError("");
    try {
      await switchResto(id);
      window.location.replace("/"); // tout recharger : tâches, missions, planning et couleurs du resto choisi
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }

  const current = list?.find((r) => r.courant);
  return (
    <Card as="section" aria-label="Mon restaurant">
      <CardHeader title="Mon restaurant" />
      {list === null ? (
        <p className="text-small text-muted">Chargement…</p>
      ) : (
        <>
          <p className="text-body font-medium text-fg">{current?.nom ?? "Aucun"}</p>
          {current && <p className="text-small text-muted">Tu y es {current.role === "responsable" ? "responsable" : "caissier"}{app ? ` · ${app.profile.prenom}` : ""}.</p>}
          {list.length > 1 && (
            <>
              <p className="mb-2 mt-4 text-small font-medium text-muted">Passer à un autre resto</p>
              <div className="flex flex-wrap gap-2">
                {list.filter((r) => !r.courant).map((r) => (
                  <Chip key={r.id} on={false} disabled={busy} onClick={() => void pick(r.id)}>
                    {r.sigle} · {r.nom}
                  </Chip>
                ))}
              </div>
            </>
          )}
          {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}
          <div className="mt-4">
            {joining ? (
              <JoinResto />
            ) : (
              <Button variant="ghost" icon={Plus} onClick={() => setJoining(true)}>Rejoindre un autre resto avec un code</Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
