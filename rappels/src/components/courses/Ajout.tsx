"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import { Plus } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { MicButton } from "@/components/courses/Dictee";
import { cleanNom, lireSaisie, normNom, rayonProbable, recentsPour, suggestions, validateLigne, type Article, type Ligne, type Magasin, type Recent } from "@/lib/courses";
import { showToast } from "@/lib/toast";

export type NouveauProduit = { nom: string; qte: number; unite: string; rayon: string };

const AIDE_CLE = "hb-courses-aide-ajout";
/** Phrase d'aide sous le champ : elle disparaît dès le premier produit ajouté (jamais un tutoriel obligatoire). */
export function useAideAjout(): [boolean, () => void] {
  const [vue, setVue] = useState(false);
  useEffect(() => {
    try { void Promise.resolve().then(() => setVue(localStorage.getItem(AIDE_CLE) !== "1")); } catch { /* rien */ }
  }, []);
  return [vue, () => { setVue(false); try { localStorage.setItem(AIDE_CLE, "1"); } catch { /* rien */ } }];
}

/**
 * Ajout rapide : un champ fixe en haut, le clavier reste ouvert pour enchaîner. Entrée (ou une pastille) ajoute tout de suite :
 * « 2 kg tomates » donne le nom, la quantité et l'unité ; le rayon et l'unité viennent du catalogue, sinon d'une estimation selon le nom.
 */
export function Ajout({ magasin, rayons, lignes, articles, recents, compact, aide, inputRef, onAjouter }: {
  magasin: Magasin; rayons: string[]; lignes: Ligne[]; articles: Article[]; recents: Recent[]; compact?: boolean; aide?: boolean;
  inputRef: RefObject<HTMLInputElement | null>; onAjouter: (p: NouveauProduit) => void;
}) {
  const [texte, setTexte] = useState("");
  const saisie = lireSaisie(texte);
  const dansListe = useMemo(() => lignes.filter((l) => l.statut === "a_acheter").map((l) => l.nom), [lignes]);
  const sugg = texte.trim() ? suggestions(articles, saisie.nom, 5, dansListe) : [];
  const puces = useMemo(() => {
    if (compact) return [];
    const dans = new Set(dansListe.map(normNom));
    const favoris = articles.filter((a) => a.favori && !dans.has(normNom(a.nom))).map((a): Recent => ({ nom: a.nom, unite: a.unite, rayon: a.rayon, magasinId: a.magasinId }));
    const vus = new Set<string>();
    return [...favoris, ...recentsPour(recents, magasin.id, dansListe, 12)].filter((r) => { const k = normNom(r.nom); if (vus.has(k)) return false; vus.add(k); return true; }).slice(0, 12);
  }, [compact, articles, recents, magasin.id, dansListe]);

  function ajouter(nom: string, qte: number, unite: string | null) {
    const pb = validateLigne(nom, qte);
    if (pb) { showToast(pb, ""); return; }
    const art = articles.find((a) => normNom(a.nom) === normNom(nom));
    const rec = recents.find((r) => normNom(r.nom) === normNom(nom));
    const brut = art?.rayon ?? rec?.rayon;
    onAjouter({ nom: cleanNom(nom), qte, unite: unite ?? art?.unite ?? rec?.unite ?? "pièce", rayon: brut && rayons.includes(brut) ? brut : rayonProbable(nom, rayons) });
    setTexte("");
    inputRef.current?.focus();
  }
  const submit = () => { if (saisie.nom.trim()) ajouter(saisie.nom, saisie.qte, saisie.unite); };
  const gardeLeClavier = (e: { preventDefault: () => void }) => e.preventDefault(); // toucher une pastille ne ferme pas le clavier

  return (
    <section aria-label="Ajouter un produit" className="space-y-2">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex items-center gap-2">
        <Input
          ref={inputRef}
          aria-label="Ajouter un produit"
          value={texte}
          maxLength={90}
          autoComplete="off"
          enterKeyHint="send"
          placeholder="Ajouter un produit"
          onChange={(e) => setTexte(e.target.value)}
          className="!min-h-14 !text-[1.125rem]"
        />
        <MicButton label="Dicter un produit" className="!size-14" onText={(t) => { const d = lireSaisie(t); if (d.nom.trim()) ajouter(d.nom, d.qte, d.unite); }} />
        <Button type="submit" variant="primary" icon={Plus} aria-label="Ajouter" disabled={!texte.trim()} onPointerDown={gardeLeClavier} onMouseDown={gardeLeClavier} className="press !min-h-14 shrink-0 !px-4">Ajouter</Button>
      </form>
      {aide && !texte && <p className="text-small text-subtle">Écris un produit puis appuie sur Entrée. Tu peux aussi le dicter avec le micro.</p>}
      {sugg.length > 0 && (
        <ul aria-label="Suggestions" className="flex gap-2 overflow-x-auto pb-1">
          {sugg.map((a) => (
            <li key={a.id} className="shrink-0">
              <button type="button" onPointerDown={gardeLeClavier} onMouseDown={gardeLeClavier} onClick={() => ajouter(a.nom, saisie.avecQuantite ? saisie.qte : 1, saisie.unite ?? a.unite)} className="press inline-flex min-h-12 items-center rounded-control border border-hairline-strong bg-surface px-3 text-body text-fg hover:bg-surface-2">{a.nom}</button>
            </li>
          ))}
        </ul>
      )}
      {puces.length > 0 && !texte && (
        <ul aria-label="Produits récents" className="flex gap-2 overflow-x-auto pb-1">
          {puces.map((r) => (
            <li key={r.nom} className="shrink-0">
              <button type="button" onPointerDown={gardeLeClavier} onMouseDown={gardeLeClavier} onClick={() => ajouter(r.nom, 1, r.unite)} aria-label={`Ajouter ${r.nom}`} className="press inline-flex min-h-12 items-center gap-1.5 rounded-control border border-hairline bg-surface-2 px-3 text-body text-fg hover:bg-surface">
                <Plus aria-hidden size={16} className="text-muted" />{r.nom}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
