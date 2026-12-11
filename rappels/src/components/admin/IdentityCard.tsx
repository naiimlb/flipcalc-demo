"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { logoError, normalizeHex, previewPalette } from "@/lib/admin";
import { cleanLogos, saveIdentity, uploadLogo, type Fiche } from "@/lib/admin-data";
import { syncBrand } from "@/lib/brand-store";
import { parseBrand, type Brand } from "@/lib/brand";
import { showToast } from "@/lib/toast";
import { BrandPreview } from "./BrandPreview";
import { Icon } from "@/components/ui";
import { ErrorLine, field, ghostBtn, label, primaryBtn, Section } from "./ui";

const storedPrimary = (f: Fiche) => {
  const p = (f.couleurs as { primary?: unknown } | null)?.primary;
  return typeof p === "string" && normalizeHex(p) ? normalizeHex(p)! : f.brand.colors.primary;
};

/** Nom, sigle, logo et couleur du resto, avec un aperçu en direct et le contrôle de lisibilité. */
export function IdentityCard({ fiche, own, onSaved }: { fiche: Fiche; own: boolean; onSaved: () => void }) {
  const [nom, setNom] = useState(fiche.nom);
  const [sigle, setSigle] = useState(fiche.sigle);
  const [hex, setHex] = useState(storedPrimary(fiche));
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const file = picked?.file ?? null;
  const filePreview = picked?.url ?? null;
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  // L'aperçu local de l'image choisie est libéré quand on la remplace, qu'on l'enregistre ou qu'on quitte l'écran.
  const urlRef = useRef<string | null>(null);
  const setFile = (f: File | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = f ? URL.createObjectURL(f) : null;
    setPicked(f && urlRef.current ? { file: f, url: urlRef.current } : null);
  };
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const initialHex = storedPrimary(fiche);
  const chosen = normalizeHex(hex);
  const palette = useMemo(() => previewPalette(hex), [hex]);
  const logoSrc = removeLogo ? null : (filePreview ?? fiche.logoUrl);
  const brand: Brand = parseBrand({ slug: fiche.slug, nom: nom.trim() || fiche.nom, sigle: sigle.trim() || fiche.sigle, logo_url: null, couleurs: { primary: chosen ?? initialHex } });
  const colorChanged = chosen !== null && chosen !== initialHex;
  const dirty = nom.trim() !== fiche.nom || sigle.trim() !== fiche.sigle || colorChanged || file !== null || removeLogo;
  const valid = nom.trim().length >= 1 && sigle.trim().length >= 1 && chosen !== null;

  function pick(f: File | undefined) {
    if (!f) return;
    const err = logoError(f);
    if (err) return setError(err);
    setError("");
    setRemoveLogo(false);
    setFile(f);
  }

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      let logoUrl = removeLogo ? null : fiche.logoUrl;
      if (file) logoUrl = await uploadLogo(fiche.id, file);
      await saveIdentity(fiche.id, { nom: nom.trim(), sigle: sigle.trim(), logoUrl, couleur: colorChanged ? chosen : null });
      if (file || removeLogo) void cleanLogos(fiche.id, logoUrl);
      setFile(null);
      setRemoveLogo(false);
      if (own) await syncBrand(fiche.id); // l'app change de couleurs tout de suite
      showToast("Enregistré", "Nom, logo et couleurs à jour.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Section title="Identité" hint="Le nom, le logo et les couleurs qu'on voit partout : écran de démarrage, icône, notifications.">
      <label htmlFor="adm-nom" className={label}>Nom du resto</label>
      <input id="adm-nom" value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} className={field} />

      <label htmlFor="adm-sigle" className={label}>Sigle (le logo quand il n&apos;y a pas d&apos;image, 6 caractères au plus)</label>
      <input id="adm-sigle" value={sigle} maxLength={6} onChange={(e) => setSigle(e.target.value)} className={field} />

      <p className={label}>Logo</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-16 min-w-20 items-center justify-center overflow-hidden rounded-control border border-hairline-strong bg-surface-2 px-2">
          {logoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoSrc} alt="Logo actuel" className="max-h-14 w-auto object-contain" />
          ) : (
            <span className="text-heading font-semibold text-accent-ink">{brand.sigle}</span>
          )}
        </span>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choisir un logo" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" onClick={() => input.current?.click()} className={ghostBtn}>{logoSrc ? "Changer l'image" : "Choisir une image"}</button>
        {logoSrc && <button type="button" onClick={() => { setFile(null); setRemoveLogo(true); }} className="min-h-11 px-2 text-small text-muted underline">Retirer</button>}
      </div>
      <p className="mt-2 text-small text-subtle">PNG, JPEG ou WebP. L&apos;image est réduite automatiquement. Un fond transparent est le plus joli.</p>

      <label htmlFor="adm-hex" className={label}>Couleur principale</label>
      <div className="flex items-center gap-3">
        <input type="color" aria-label="Choisir la couleur" value={chosen ?? initialHex} onChange={(e) => setHex(e.target.value)} className="h-11 w-16 shrink-0 cursor-pointer rounded-control border border-hairline-strong bg-surface-2 p-1" />
        <input id="adm-hex" value={hex} maxLength={7} inputMode="text" autoCapitalize="none" spellCheck={false} onChange={(e) => setHex(e.target.value)} className={`${field} font-mono`} aria-invalid={chosen === null} />
      </div>
      {chosen === null && <p className="mt-1 text-small text-danger">Code couleur attendu, par exemple #1d9bf0.</p>}

      {palette && (
        <div className="mt-4" aria-live="polite">
          <p className={`mb-2 rounded-control border px-3 py-2 text-small ${palette.adjusted || palette.checks.some((c) => !c.ok) ? "border-warn/30 bg-warn/10 text-fg" : "border-hairline bg-surface-2 text-muted"}`}>{palette.message}</p>
          <ul className="mb-3 space-y-1 text-small">
            {palette.checks.map((c) => (
              <li key={c.label} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5"><Icon icon={c.ok ? Check : AlertTriangle} size={14} className={c.ok ? "text-ok" : "text-warn"} />{c.label}</span>
                <span className="tnum font-medium text-fg">{c.ratio.toLocaleString("fr-FR")} <span className="font-normal text-subtle">(≥ {c.need.toLocaleString("fr-FR")})</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mb-2 mt-4 text-small font-medium text-muted">Aperçu (sombre et clair)</p>
      <div className="grid gap-3 md:grid-cols-2">
        <BrandPreview brand={brand} logoSrc={logoSrc} theme="dark" />
        <BrandPreview brand={brand} logoSrc={logoSrc} theme="light" />
      </div>

      <ErrorLine text={error} />
      <button type="button" disabled={!dirty || !valid || busy} onClick={() => void save()} className={`${primaryBtn} mt-4`}>{busy ? "Enregistrement…" : "Enregistrer l'identité"}</button>
    </Section>
  );
}
