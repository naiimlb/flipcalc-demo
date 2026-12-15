"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { ErrorLine, Lab, Stepper } from "@/components/stock/bits";
import { Button, CheckRow, Field, Input, Select } from "@/components/ui";
import { PhotoField } from "@/components/courses/PhotoField";
import { UNITES, cleanNom, normNom, validateLigne, NOM_MAX, type Ligne, type Magasin } from "@/lib/courses";
import { definirFavori, definirPhoto, deplacerLigne } from "@/lib/courses-data";
import { newId } from "@/lib/courses-offline";
import { enqueue, supprimerAvecAnnulation, sync } from "@/lib/courses-store";
import { showToast } from "@/lib/toast";
import { showUndo } from "@/lib/undo";

const uniteOptions = (u: string) => (UNITES.includes(u as (typeof UNITES)[number]) ? [...UNITES] : [u, ...UNITES]);

/**
 * Modifier un produit. Pas de bouton « Enregistrer » : chaque changement part tout seul (même sans réseau),
 * et « Supprimer » se rattrape avec le bandeau « Annuler » au lieu d'une fenêtre de confirmation.
 */
export function Modifier({ ligne, magasin, rayons, autres, favoriNoms, onClose }: { ligne: Ligne; magasin: Magasin; rayons: string[]; autres: Magasin[]; favoriNoms: string[]; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [nom, setNom] = useState(ligne.nom);
  const [qte, setQte] = useState(ligne.qte);
  const [unite, setUnite] = useState(ligne.unite);
  const [rayon, setRayon] = useState(ligne.rayon);
  const [note, setNote] = useState(ligne.note ?? "");
  const [fav, setFav] = useState(favoriNoms.some((n) => normNom(n) === normNom(ligne.nom)));
  const [vers, setVers] = useState("");
  const [photo, setPhoto] = useState<string | null>(ligne.photoPath);
  const [error, setError] = useState("");
  const problem = validateLigne(nom, qte);

  const vals = useRef({ nom, qte, unite, rayon, note });
  const dernier = useRef({ nom: ligne.nom, qte: ligne.qte, unite: ligne.unite, rayon: ligne.rayon, note: ligne.note });
  useEffect(() => { vals.current = { nom, qte, unite, rayon, note }; });
  const commit = useCallback(() => {
    const v = vals.current;
    if (validateLigne(v.nom, v.qte)) return;
    const n = { nom: cleanNom(v.nom), qte: v.qte, unite: v.unite, rayon: v.rayon, note: v.note.trim() || null };
    const d = dernier.current;
    if (n.nom === d.nom && n.qte === d.qte && n.unite === d.unite && n.rayon === d.rayon && n.note === d.note) return;
    dernier.current = n;
    enqueue({ id: newId(), at: new Date().toISOString(), t: "modifie", ligne: ligne.id, ...n });
  }, [ligne.id]);
  useEffect(() => { const t = setTimeout(commit, 500); return () => clearTimeout(t); }, [nom, qte, unite, rayon, note, commit]);
  useEffect(() => () => commit(), [commit]); // à la fermeture : ce qui reste part tout de suite

  const supprimer = () => {
    const annuler = supprimerAvecAnnulation(ligne.id, (id) => ({ id: newId(), at: new Date().toISOString(), t: "supprime", ligne: id }));
    showUndo(`${ligne.nom} supprimé`, annuler);
    closeRef.current?.();
  };
  const changerFavori = (v: boolean) => {
    setFav(v);
    void definirFavori(cleanNom(nom), v, magasin.id, unite, rayon).catch((e: unknown) => { setFav(!v); showToast(e instanceof Error ? e.message : "Pas enregistré", ""); });
  };
  const deplacer = async () => {
    try {
      commit();
      await sync();
      await deplacerLigne(ligne.id, vers);
      await sync();
      showToast("Produit déplacé", "");
      closeRef.current?.();
    } catch (e) { setError(e instanceof Error ? e.message : "Réessaie."); }
  };

  return (
    <Sheet label="Modifier le produit" onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">Modifier le produit</h2>
      <p className="text-small text-subtle">Tout est enregistré automatiquement.</p>
      <div className="mt-3 space-y-4">
        <Field label="Nom" error={nom && problem && /nom/i.test(problem) ? problem : undefined}>
          {(id, d) => <Input id={id} aria-describedby={d} value={nom} maxLength={NOM_MAX} onChange={(e) => setNom(e.target.value)} className="!min-h-12" />}
        </Field>
        <div>
          <Lab>Quantité</Lab>
          <div className="flex flex-wrap items-center gap-2">
            <Stepper value={qte} step={unite === "kg" || unite === "L" ? 0.5 : 1} onChange={setQte} labels={{ minus: "Moins", plus: "Plus", input: "Quantité" }} />
            <Select aria-label="Unité" value={unite} onChange={(e) => setUnite(e.target.value)} className="!w-32 !min-h-12">
              {uniteOptions(unite).map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <Lab htmlFor="ed-rayon">Rayon</Lab>
          <Select id="ed-rayon" value={rayon} onChange={(e) => setRayon(e.target.value)} className="!min-h-12">
            {(rayons.includes(rayon) ? rayons : [rayon, ...rayons]).map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <Field label="Note (marque, taille…)">
          {(id) => <Input id={id} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Facultatif" className="!min-h-12" />}
        </Field>
        <div>
          <Lab>Photo du produit</Lab>
          <PhotoField path={photo} dossier="photos" labelAjouter="Prendre une photo"
            onSaved={async (p) => { await definirPhoto(ligne.id, p); setPhoto(p); void sync(); }} />
        </div>
        <CheckRow checked={fav} onChange={changerFavori}>Produit favori (toujours proposé en pastille)</CheckRow>
        {autres.length > 0 && (
          <div>
            <Lab htmlFor="ed-vers">Déplacer vers un autre magasin</Lab>
            <div className="flex gap-2">
              <Select id="ed-vers" value={vers} onChange={(e) => setVers(e.target.value)} className="!min-h-12">
                <option value="">Choisir un magasin</option>
                {autres.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
              </Select>
              <Button className="!min-h-12" disabled={!vers} onClick={() => void deplacer()}>Déplacer</Button>
            </div>
          </div>
        )}
      </div>
      <ErrorLine text={error} />
      <SheetFooter>
        <Button variant="primary" full className="press !min-h-12" onClick={() => closeRef.current?.()}>Fermer</Button>
        <Button variant="danger" full icon={Trash2} className="press !min-h-12" onClick={supprimer}>Supprimer ce produit</Button>
      </SheetFooter>
    </Sheet>
  );
}
