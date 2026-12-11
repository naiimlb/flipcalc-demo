"use client";

import { PauseCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { retryAuth, signOut } from "@/lib/auth";
import { myRestaurants, switchResto, type MyResto } from "@/lib/team-admin";
import { reloadTo } from "@/lib/super-data";
import { Logo } from "./Logo";
import { Button, Icon } from "./ui";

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
    <div className="mx-auto flex min-h-[calc(100dvh-2rem)] w-full max-w-[400px] flex-col items-center justify-center py-8 text-center">
      <div className="mb-5 flex justify-center"><Logo height={48} /></div>
      <span className="flex size-10 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted"><Icon icon={PauseCircle} size={20} /></span>
      <h1 className="mt-4 text-title font-semibold text-fg">{statut === "suspendu" ? "Ton resto est suspendu." : "Ton resto n'est plus disponible."}</h1>
      <p className="mt-2 max-w-[320px] text-body text-muted">
        {nom ? `${nom} : ` : ""}tu n&apos;y as plus accès pour le moment. Rien n&apos;est perdu. Contacte ton responsable.
      </p>
      {others.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-small font-medium text-muted">Passer à un autre resto</p>
          <div className="flex flex-wrap justify-center gap-2">
            {others.map((r) => (
              <Button key={r.id} variant="secondary" disabled={busy} onClick={() => void pick(r.id)}>
                {r.sigle} · {r.nom}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-8 w-full max-w-[320px] space-y-2">
        <Button variant="primary" full onClick={retryAuth}>Réessayer</Button>
        <Button variant="ghost" full onClick={() => void signOut()}>Me déconnecter</Button>
      </div>
    </div>
  );
}
