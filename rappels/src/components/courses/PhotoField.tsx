"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { ErrorLine } from "@/components/stock/bits";
import { Button } from "@/components/ui";
import { compresserImage, envoyerFichier, retirerFichier, urlSignee, type Dossier } from "@/lib/courses-photos";
import { newId } from "@/lib/courses-offline";
import { useAppState } from "@/lib/store";

/** Affiche une photo privée (adresse temporaire) ; rien tant qu'elle n'est pas disponible (hors ligne, pas le droit). */
export function Photo({ path, alt, className = "" }: { path: string | null; alt: string; className?: string }) {
  const [got, setGot] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void urlSignee(path).then((u) => alive && setGot({ path, url: u }));
    return () => { alive = false; };
  }, [path]);
  const url = path && got?.path === path ? got.url : null;
  // eslint-disable-next-line @next/next/no-img-element -- adresse signée temporaire : pas d'optimisation possible
  return url ? <img src={url} alt={alt} className={`rounded-control border border-hairline object-cover ${className}`} /> : null;
}

/**
 * Ajouter, remplacer ou retirer une photo (produit ou ticket). La photo est réduite sur le téléphone, envoyée dans le dossier du resto,
 * puis `onSaved(chemin)` l'enregistre côté base. `voir` = false : on n'affiche pas l'aperçu (un employé ne relit pas les tickets).
 */
export function PhotoField({ path, dossier, onSaved, labelAjouter, labelChanger, voir = true }: {
  path: string | null; dossier: Dossier; onSaved: (path: string | null) => Promise<void>; labelAjouter: string; labelChanger?: string; voir?: boolean;
}) {
  const restoId = useAppState()?.profile.restoId ?? null;
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [envoye, setEnvoye] = useState(false);

  async function pick(file: File | undefined) {
    if (!file || !restoId) return;
    setBusy(true);
    setError("");
    try {
      const blob = await compresserImage(file);
      const nouveau = await envoyerFichier(restoId, dossier, blob, newId());
      await onSaved(nouveau);
      if (path && path !== nouveau) void retirerFichier(path);
      setEnvoye(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }
  async function retirer() {
    setBusy(true);
    setError("");
    try {
      await onSaved(null);
      if (path) void retirerFichier(path);
      setEnvoye(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  const a = path !== null || envoye;
  return (
    <div className="space-y-2">
      {voir && path && <Photo path={path} alt={dossier === "tickets" ? "Ticket de caisse" : "Photo du produit"} className="max-h-56 w-full" />}
      {!voir && a && <p className="text-small text-muted">Photo envoyée.</p>}
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <div className="flex flex-wrap gap-2">
        <Button icon={Camera} disabled={busy || !restoId} onClick={() => input.current?.click()}>{busy ? "Envoi…" : a ? (labelChanger ?? "Changer la photo") : labelAjouter}</Button>
        {voir && path && <Button variant="ghost" icon={Trash2} disabled={busy} onClick={() => void retirer()}>Retirer</Button>}
      </div>
      <ErrorLine text={error} />
    </div>
  );
}
