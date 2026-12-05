"use client";

import Link from "next/link";
import { useState } from "react";
import { Switch } from "@/components/Switch";
import type { Fiche } from "@/lib/admin-data";
import { installLink, setOpenSignup } from "@/lib/team-admin";
import { showToast } from "@/lib/toast";
import { ErrorLine, ghostBtn, Section } from "./ui";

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
      showToast(on ? "🔓 Inscription libre activée" : "🔒 Inscription sur invitation", "");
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
        showToast("📋 Lien copié", "Envoie-le à la personne.");
      }
    } catch {
      /* partage annulé */
    }
  }

  return (
    <Section title="Équipe et accès" hint={`${fiche.nbMembres} personne${fiche.nbMembres > 1 ? "s" : ""} dont ${fiche.nbResponsables} responsable${fiche.nbResponsables > 1 ? "s" : ""}.`}>
      {own ? (
        <>
          <Link href="/membres" className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pink text-base font-extrabold text-white shadow-pop">Gérer les employés et les codes</Link>
          <div className="mt-4 flex items-center justify-between gap-3">
            <span>
              <span className="block text-[15px] font-semibold">Inscription libre</span>
              <span className="block text-xs text-mute">{fiche.inscriptionLibre ? "N'importe qui peut créer un compte dans ce resto." : "Il faut un code d'invitation pour s'inscrire."}</span>
            </span>
            <Switch checked={fiche.inscriptionLibre} label="Inscription libre" onChange={(v) => { if (!busy) void toggle(v); }} />
          </div>
        </>
      ) : (
        <p className="text-sm text-mute">Les employés se gèrent depuis le compte du responsable de ce resto. Ici, tu peux lui renvoyer un code d&apos;invitation (liste des restos).</p>
      )}
      <p className="mb-1.5 mt-5 text-sm font-semibold text-mute">Lien d&apos;installation de l&apos;app</p>
      <p className="mb-2 break-all rounded-2xl bg-canvas px-3 py-2 text-sm font-semibold">{link || `/r/${fiche.slug}`}</p>
      <button type="button" onClick={() => void share()} className={ghostBtn}>📲 Partager le lien</button>
      <ErrorLine text={error} />
    </Section>
  );
}
