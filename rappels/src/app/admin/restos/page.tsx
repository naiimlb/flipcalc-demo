"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BrandPreview } from "@/components/admin/BrandPreview";
import { ErrorLine, field, ghostBtn, label, primaryBtn, Section } from "@/components/admin/ui";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
import { isHexColor, normalizeHex, previewPalette, slugError, slugify, suggestSigle } from "@/lib/admin";
import { createResto, inviteResponsable, isPlatformAdmin, listRestos, type RestoRow } from "@/lib/admin-data";
import { parseBrand } from "@/lib/brand";
import { prettyCode, installLink, inviteLink } from "@/lib/team-admin";
import { showToast } from "@/lib/toast";

type Fresh = { nom: string; slug: string; code: string };

async function shareText(title: string, text: string, url: string) {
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

/** Plateforme : tous les restos, en créer un nouveau (avec un code pour son premier responsable). Réservé à l'administrateur. */
export default function RestosPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [list, setList] = useState<RestoRow[] | null>(null);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [busy, setBusy] = useState(false);
  const [nom, setNom] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [sigle, setSigle] = useState("");
  const [sigleTouched, setSigleTouched] = useState(false);
  const [hex, setHex] = useState("#1d9bf0");

  const reload = useCallback(() => void listRestos().then(setList, (e) => setError(e instanceof Error ? e.message : "Impossible de charger.")), []);
  useEffect(() => {
    void isPlatformAdmin().then((ok) => {
      setAllowed(ok);
      if (ok) reload();
    });
  }, [reload]);

  const effSlug = slugTouched ? slug : slugify(nom);
  const effSigle = sigleTouched ? sigle : suggestSigle(nom);
  const chosen = normalizeHex(hex);
  const palette = useMemo(() => previewPalette(hex), [hex]);
  const sErr = effSlug ? slugError(effSlug) : null;
  const valid = nom.trim().length > 0 && !!effSlug && !sErr && effSigle.trim().length > 0 && chosen !== null;
  const taken = list?.some((r) => r.slug === effSlug) ?? false;

  async function create() {
    if (!valid || taken || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await createResto({ nom: nom.trim(), slug: effSlug, sigle: effSigle.trim(), couleur: chosen });
      setFresh({ nom: nom.trim(), slug: r.slug, code: r.code });
      setNom("");
      setSlug("");
      setSlugTouched(false);
      setSigle("");
      setSigleTouched(false);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  async function newCode(r: RestoRow) {
    setBusy(true);
    setError("");
    try {
      const c = await inviteResponsable(r.id);
      setFresh({ nom: r.nom, slug: r.slug, code: c.code });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  if (allowed === null) return <Skeleton />;
  if (!allowed) {
    return (
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">Page réservée à l&apos;administrateur</p>
        <p className="mt-2 text-sm text-mute">Seul l&apos;administrateur de la plateforme crée et gère les restos.</p>
        <Link href="/reglages" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour aux réglages</Link>
      </div>
    );
  }

  const preview = parseBrand({ slug: effSlug || null, nom: nom.trim() || "Nom du resto", sigle: effSigle || "#", couleurs: { primary: chosen ?? "#1d9bf0" } });
  return (
    <>
      <Header title="Les restos" />
      <div className="space-y-4">
        {fresh && (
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
            <button type="button" onClick={() => setFresh(null)} className="mt-2 min-h-11 text-sm font-bold text-mute underline">Fermer</button>
          </section>
        )}

        <Section title="Nouveau resto" hint="Il démarre avec les horaires et les règles de #hb ; son responsable les règle ensuite dans Administration.">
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
          <button type="button" disabled={!valid || taken || busy} onClick={() => void create()} className={`${primaryBtn} mt-4`}>{busy ? "Création…" : "Créer le resto"}</button>
        </Section>

        <Section title={`Restos${list ? ` (${list.length})` : ""}`}>
          {list === null ? (
            <p className="text-sm text-mute">Chargement…</p>
          ) : (
            <ul className="space-y-3">
              {list.map((r) => (
                <li key={r.id} className="rounded-2xl border-2 border-line p-3">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-11 min-w-14 items-center justify-center rounded-xl px-2 text-base font-extrabold text-white" style={{ background: r.brand.colors.primary }}>{r.sigle}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-extrabold">{r.nom}{r.parDefaut ? " · par défaut" : ""}</span>
                      <span className="block text-xs text-mute">/r/{r.slug} · {r.nbMembres} membre{r.nbMembres > 1 ? "s" : ""} · {r.nbResponsables} responsable{r.nbResponsables > 1 ? "s" : ""}</span>
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/admin?resto=${r.id}`} className={`${ghostBtn} inline-flex items-center`}>⚙️ Régler</Link>
                    <button type="button" disabled={busy} onClick={() => void newCode(r)} className={ghostBtn}>🔑 Code responsable</button>
                    <button type="button" onClick={() => void shareText(r.nom, `Installe l'app ${r.nom} : ${installLink(r.slug)}`, installLink(r.slug))} className={ghostBtn}>📲 Lien</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Link href="/reglages" className="inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline underline-offset-4">← Réglages</Link>
      </div>
    </>
  );
}
