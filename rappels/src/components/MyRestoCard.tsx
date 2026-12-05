"use client";

import { useEffect, useState } from "react";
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
    <section className="rounded-3xl bg-white p-4 shadow-card" aria-label="Mon restaurant">
      <h2 className="h-street mb-3 text-xl">Mon restaurant</h2>
      {list === null ? (
        <p className="text-sm text-mute">Chargement…</p>
      ) : (
        <>
          <p className="text-[17px] font-extrabold">{current?.nom ?? "Aucun"}</p>
          {current && <p className="text-sm text-mute">Tu y es {current.role === "responsable" ? "responsable" : "caissier"}{app ? ` · ${app.profile.prenom}` : ""}.</p>}
          {list.length > 1 && (
            <>
              <p className="mb-2 mt-4 text-sm font-bold text-mute">Passer à un autre resto</p>
              <div className="flex flex-wrap gap-2">
                {list.filter((r) => !r.courant).map((r) => (
                  <button key={r.id} type="button" disabled={busy} onClick={() => void pick(r.id)} className="min-h-11 rounded-full border-2 border-pink bg-white px-4 text-[15px] font-bold text-pink-deep disabled:opacity-50">
                    {r.sigle} · {r.nom}
                  </button>
                ))}
              </div>
            </>
          )}
          {error && <p role="alert" className="mt-3 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}
          <div className="mt-4">
            {joining ? (
              <JoinResto />
            ) : (
              <button type="button" onClick={() => setJoining(true)} className="min-h-11 text-sm font-bold text-pink-deep underline">+ Rejoindre un autre resto avec un code</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
