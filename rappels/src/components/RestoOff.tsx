"use client";

import { useEffect, useState } from "react";
import { retryAuth, signOut } from "@/lib/auth";
import { myRestaurants, switchResto, type MyResto } from "@/lib/team-admin";
import { reloadTo } from "@/lib/super-data";
import { Logo } from "./Logo";

/** Écran d'un membre dont le resto est suspendu ou à la corbeille : rien d'autre n'est affiché, la base ne lui donne plus rien. */
export function RestoOff({ statut, nom }: { statut: "suspendu" | "supprime"; nom: string }) {
  const [others, setOthers] = useState<MyResto[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    myRestaurants().then((l) => alive && setOthers(l.filter((r) => !r.courant)), () => undefined);
    return () => {
      alive = false;
    };
  }, []);
  async function pick(id: string) {
    setBusy(true);
    try {
      await switchResto(id);
      reloadTo("/");
    } catch {
      setBusy(false);
    }
  }
  return (
    <div className="pt-6 text-center">
      <div className="mb-4 flex justify-center"><Logo height={56} /></div>
      <h1 className="h-street text-3xl">{statut === "suspendu" ? "Ton resto est suspendu." : "Ton resto n'est plus disponible."}</h1>
      <p className="mx-auto mt-3 max-w-[300px] text-[15px] font-medium text-mute">
        {nom ? `${nom} : ` : ""}tu n&apos;y as plus accès pour le moment. Rien n&apos;est perdu. Contacte ton responsable.
      </p>
      {others.length > 0 && (
        <div className="mt-5">
          <p className="mb-2 text-sm font-bold text-mute">Passer à un autre resto</p>
          <div className="flex flex-wrap justify-center gap-2">
            {others.map((r) => (
              <button key={r.id} type="button" disabled={busy} onClick={() => void pick(r.id)} className="min-h-11 rounded-full border-2 border-pink bg-white px-4 text-[15px] font-bold text-pink-deep disabled:opacity-50">
                {r.sigle} · {r.nom}
              </button>
            ))}
          </div>
        </div>
      )}
      <button type="button" onClick={retryAuth} className="mt-6 min-h-14 rounded-full bg-pink px-8 text-lg font-extrabold text-white shadow-pop">Réessayer</button>
      <button type="button" onClick={() => void signOut()} className="mt-4 block min-h-11 w-full text-sm font-bold text-mute underline">Me déconnecter</button>
    </div>
  );
}
