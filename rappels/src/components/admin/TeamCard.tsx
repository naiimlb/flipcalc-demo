"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import { Switch } from "@/components/Switch";
import type { Fiche } from "@/lib/admin-data";
import { installLink, setOpenSignup } from "@/lib/team-admin";
import { showToast } from "@/lib/toast";
import { ButtonLink, Button, Input } from "@/components/ui";
import { ErrorLine, Section } from "./ui";

/** Équipe : effectifs, accès à la gestion des employés (codes d'invitation, rôles), inscription libre et lien d'installation. */
export function TeamCard({ fiche, own, onSaved }: { fiche: Fiche; own: boolean; onSaved: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const link = typeof window === "undefined" ? "" : installLink(fiche.slug);

  async function toggle(on: boolean) {
    setBusy(true);
    setError("");
    try {
      await setOpenSignup(on);
      showToast(on ? "Inscription libre activée" : "Inscription sur invitation", "");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  async function share() {
    const text = `Installe l'app ${fiche.nom} : ${link}`;
    try {
      if (navigator.share) await navigator.share({ title: fiche.nom, text, url: link });
      else {
        await navigator.clipboard.writeText(link);
        showToast("Lien copié", "Envoie-le à la personne.");
      }
    } catch {
      /* partage annulé */
    }
  }

  return (
    <Section title="Équipe et accès" hint={`${fiche.nbMembres} personne${fiche.nbMembres > 1 ? "s" : ""} dont ${fiche.nbResponsables} responsable${fiche.nbResponsables > 1 ? "s" : ""}.`}>
      {own ? (
        <>
          <ButtonLink href="/membres" variant="primary" full>Gérer les employés et les codes</ButtonLink>
          <div className="mt-4 flex items-center justify-between gap-3">
            <span>
              <span className="block text-body font-medium text-fg">Inscription libre</span>
              <span className="block text-small text-muted">{fiche.inscriptionLibre ? "N'importe qui peut créer un compte dans ce resto." : "Il faut un code d'invitation pour s'inscrire."}</span>
            </span>
            <Switch checked={fiche.inscriptionLibre} label="Inscription libre" onChange={(v) => { if (!busy) void toggle(v); }} />
          </div>
        </>
      ) : (
        <p className="text-small text-muted">Les employés se gèrent depuis le compte du responsable de ce resto. Ici, tu peux lui renvoyer un code d&apos;invitation (liste des restos).</p>
      )}
      <p className="mb-1.5 mt-5 text-small font-medium text-muted">Lien d&apos;installation de l&apos;app</p>
      <Input readOnly aria-label="Lien d'installation" value={link || `/r/${fiche.slug}`} onFocus={(e) => e.target.select()} className="mb-2 font-mono" />
      <Button variant="secondary" icon={Share2} onClick={() => void share()}>Partager le lien</Button>
      <ErrorLine text={error} />
    </Section>
  );
}
