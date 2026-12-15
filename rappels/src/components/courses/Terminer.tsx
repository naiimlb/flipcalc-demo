"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Flag } from "lucide-react";
import { Confirm } from "@/components/stock/Confirm";
import { ErrorLine } from "@/components/stock/bits";
import { Button } from "@/components/ui";
import type { Ligne, Magasin } from "@/lib/courses";
import { terminerCourses } from "@/lib/courses-data";
import { newId } from "@/lib/courses-offline";
import { showToast } from "@/lib/toast";

/** « Terminer les courses » : envoie d'abord les achats en attente, puis fige le compte rendu et l'ouvre. */
export function Terminer({ magasin, lignes, enAttente, sync }: { magasin: Magasin; lignes: Ligne[]; enAttente: number; sync: () => Promise<void> }) {
  const router = useRouter();
  const cle = useRef(newId()); // la même clé pour tous les essais de CE bouton : un renvoi ne crée jamais deux comptes rendus
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reste = lignes.filter((l) => l.statut === "a_acheter").length;

  async function go() {
    setBusy(true);
    setError("");
    try {
      if (enAttente > 0) {
        await sync();
        if (!navigator.onLine) throw new Error("Pas de réseau : tes achats sont gardés sur ton téléphone. Réessaie dès que tu as du réseau.");
      }
      const id = await terminerCourses(magasin.id, cle.current);
      showToast("Compte rendu envoyé", "");
      router.push(`/courses/comptes-rendus/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible pour le moment. Réessaie.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 pb-4">
      <ErrorLine text={error} />
      <Button variant="primary" full icon={Flag} className="!min-h-14" disabled={busy || lignes.length === 0} onClick={() => setAsk(true)}>
        {busy ? "Envoi…" : "Terminer les courses"}
      </Button>
      {ask && (
        <Confirm
          title="Terminer les courses ?"
          text={reste > 0
            ? `Il reste ${reste} ${reste > 1 ? "produits" : "produit"} à acheter : ${reste > 1 ? "ils resteront" : "il restera"} dans la liste, marqué${reste > 1 ? "s" : ""} « reporté ». Ton responsable reçoit le compte rendu.`
            : "Ton responsable reçoit le compte rendu."}
          yes="Terminer"
          onYes={() => void go()}
          onClose={() => setAsk(false)}
        />
      )}
    </div>
  );
}
