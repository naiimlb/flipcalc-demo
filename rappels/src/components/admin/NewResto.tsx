"use client";

import { useMemo, useState } from "react";
import { isHexColor, normalizeHex, previewPalette, slugError, slugify, suggestSigle } from "@/lib/admin";
import { parseBrand } from "@/lib/brand";
import { installLink, inviteLink, prettyCode } from "@/lib/team-admin";
import { showToast } from "@/lib/toast";
import { BrandPreview } from "./BrandPreview";
import { ErrorLine, field, label, primaryBtn, Section } from "./ui";

export type Fresh = { nom: string; slug: string; code: string };

export async function shareText(title: string, text: string, url: string) {
  try {
    if (navigator.share) await navigator.share({ title, text, url });
    else {
      await navigator.clipboard.writeText(text);
      showToast("📋 Copié", "Envoie-le à la personne.");
    }
  } catch {
    /* partage annulé */
  }
}

export { installLink };

/** Le code du premier responsable d'un resto, à partager. */
export function FreshCode({ fresh, onClose }: { fresh: Fresh; onClose: () => void }) {
  return (
    <section className="rounded-3xl bg-pink-soft p-4 text-center" role="status" aria-label="Code du responsable">
      <p className="text-sm font-bold text-pink-deep">{fresh.nom} · code du responsable (30 jours, 1 personne)</p>
      <p className="my-2 select-all text-4xl font-extrabold tracking-[0.15em]">{prettyCode(fresh.code)}</p>
      <p className="mb-3 text-[13px] text-ink/80">La personne ouvre le lien, crée son compte avec ce code et devient responsable de ce resto.</p>
      <button
        type="button"
        onClick={() => void shareText(fresh.nom, `Voici ton accès responsable pour ${fresh.nom} : ${inviteLink(fresh.code, undefined, fresh.slug)} (code ${prettyCode(fresh.code)})`, inviteLink(fresh.code, undefined, fresh.slug))}
        className="min-h-12 w-full rounded-full bg-ink text-base font-extrabold text-white"
      >
        📤 Partager le lien d&apos;invitation
      </button>
      <button type="button" onClick={onClose} className="mt-2 min-h-11 text-sm font-bold text-mute underline">Fermer</button>
    </section>
  );
}

/** Formulaire « Nouveau resto » (nom, adresse du lien, sigle, couleur, aperçu). `create` fait la création et renvoie l'adresse et le code. */
export function NewRestoForm({ takenSlugs, create, onCreated }: {
  takenSlugs: string[];
  create: (v: { nom: string; slug: string; sigle: string; couleur: string | null }) => Promise<{ slug: string; code: string }>;
  onCreated: (fresh: Fresh) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nom, setNom] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [sigle, setSigle] = useState("");
  const [sigleTouched, setSigleTouched] = useState(false);
  const [hex, setHex] = useState("#1d9bf0");

  const effSlug = slugTouched ? slug : slugify(nom);
  const effSigle = sigleTouched ? sigle : suggestSigle(nom);
  const chosen = normalizeHex(hex);
  const palette = useMemo(() => previewPalette(hex), [hex]);
  const sErr = effSlug ? slugError(effSlug) : null;
  const valid = nom.trim().length > 0 && !!effSlug && !sErr && effSigle.trim().length > 0 && chosen !== null;
  const taken = takenSlugs.includes(effSlug);

  async function submit() {
    if (!valid || taken || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await create({ nom: nom.trim(), slug: effSlug, sigle: effSigle.trim(), couleur: chosen });
      onCreated({ nom: nom.trim(), slug: r.slug, code: r.code });
      setNom("");
      setSlug("");
      setSlugTouched(false);
      setSigle("");
      setSigleTouched(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  const preview = parseBrand({ slug: effSlug || null, nom: nom.trim() || "Nom du resto", sigle: effSigle || "#", couleurs: { primary: chosen ?? "#1d9bf0" } });
  return (
    <Section title="Nouveau resto" hint="Il démarre avec les horaires (11h–2h) et les règles standard ; son responsable les règle ensuite dans Administration.">
      <label htmlFor="new-nom" className={label}>Nom du resto</label>
      <input id="new-nom" value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} className={field} placeholder="Chez Léa" />
      <label htmlFor="new-slug" className={label}>Adresse du lien d&apos;installation</label>
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm font-semibold text-mute">/r/</span>
        <input id="new-slug" value={effSlug} maxLength={40} autoCapitalize="none" spellCheck={false} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }} className={`${field} font-mono`} aria-invalid={!!sErr || taken} />
      </div>
      {(sErr || taken) && <p className="mt-1 text-sm font-semibold text-pink-deep">{taken ? "Cette adresse est déjà prise." : sErr}</p>}
      <p className="mt-1 text-xs text-mute">Ne change plus après la création (les téléphones l&apos;ont installée).</p>
      <label htmlFor="new-sigle" className={label}>Sigle (6 caractères au plus)</label>
      <input id="new-sigle" value={effSigle} maxLength={6} onChange={(e) => { setSigleTouched(true); setSigle(e.target.value); }} className={field} />
      <label htmlFor="new-hex" className={label}>Couleur principale</label>
      <div className="flex items-center gap-3">
        <input type="color" aria-label="Choisir la couleur" value={chosen ?? "#1d9bf0"} onChange={(e) => setHex(e.target.value)} className="h-12 w-16 shrink-0 cursor-pointer rounded-2xl border-2 border-line bg-white p-1" />
        <input id="new-hex" value={hex} maxLength={7} autoCapitalize="none" spellCheck={false} onChange={(e) => setHex(e.target.value)} className={`${field} font-mono`} aria-invalid={chosen === null || !isHexColor(chosen)} />
      </div>
      {palette && <p className={`mt-3 rounded-2xl px-3 py-2 text-sm font-bold ${palette.adjusted || palette.checks.some((c) => !c.ok) ? "bg-pink-soft text-pink-deep" : "bg-canvas"}`}>{palette.message}</p>}
      <p className="mb-2 mt-4 text-sm font-semibold text-mute">Aperçu</p>
      <BrandPreview brand={preview} />
      <ErrorLine text={error} />
      <button type="button" disabled={!valid || taken || busy} onClick={() => void submit()} className={`${primaryBtn} mt-4`}>{busy ? "Création…" : "Créer le resto"}</button>
    </Section>
  );
}
