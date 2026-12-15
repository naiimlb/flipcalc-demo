"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PackagePlus, Plus, ShoppingBasket, Star, Trash2 } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { ErrorLine, Lab, Stepper } from "@/components/stock/bits";
import { Alert, BackLink, Badge, Button, ButtonLink, Card, CardHeader, CheckRow, Chip, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui";
import { MicButton } from "@/components/courses/Dictee";
import { Photo, PhotoField } from "@/components/courses/PhotoField";
import { useMagasins } from "@/components/courses/Magasins";
import {
  NOM_MAX, RAYONS_PAR_DEFAUT, UNITES, cleanNom, fmtQte, grouperParRayon, normNom, parseDictee, suggestions, validateLigne,
  type Article, type Ligne, type Magasin,
} from "@/lib/courses";
import {
  ajouterLigne, ajouterPropositions, definirFavori, definirPhoto, deplacerLigne, listArticles, listLignes, listPropositions, modifierLigne, supprimerLigne,
  type Proposition,
} from "@/lib/courses-data";
import { showToast } from "@/lib/toast";

const rayonsDe = (m: Magasin) => (m.rayons.length ? m.rayons : [...RAYONS_PAR_DEFAUT]);
const uniteOptions = (u: string) => (UNITES.includes(u as (typeof UNITES)[number]) ? [...UNITES] : [u, ...UNITES]);

/** Feuille « Modifier un produit » : nom, quantité, unité, rayon, note, favori, déplacer vers un autre magasin, supprimer. */
function EditSheet({ ligne, magasin, autres, favori, onDone, onClose }: { ligne: Ligne; magasin: Magasin; autres: Magasin[]; favori: boolean; onDone: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [nom, setNom] = useState(ligne.nom);
  const [qte, setQte] = useState(ligne.qte);
  const [unite, setUnite] = useState(ligne.unite);
  const [rayon, setRayon] = useState(ligne.rayon);
  const [note, setNote] = useState(ligne.note ?? "");
  const [fav, setFav] = useState(favori);
  const [vers, setVers] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [askDelete, setAskDelete] = useState(false);
  const [photo, setPhoto] = useState<string | null>(ligne.photoPath);
  const rayons = rayonsDe(magasin);
  const problem = validateLigne(nom, qte);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      showToast(ok, "");
      closeRef.current?.();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  const save = () => {
    if (problem || busy) return;
    void run(async () => {
      await modifierLigne(ligne.id, { nom: cleanNom(nom), qte, unite, rayon, note: note.trim() || null });
      if (fav !== favori) await definirFavori(cleanNom(nom), fav, magasin.id, unite, rayon);
    }, "Produit enregistré");
  };

  return (
    <Sheet label="Modifier le produit" onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">Modifier le produit</h2>
      <div className="mt-4 space-y-4">
        <Field label="Nom" error={nom && problem && /nom/i.test(problem) ? problem : undefined}>
          {(id, d) => <Input id={id} aria-describedby={d} value={nom} maxLength={NOM_MAX} onChange={(e) => setNom(e.target.value)} />}
        </Field>
        <div>
          <Lab>Quantité</Lab>
          <div className="flex flex-wrap items-center gap-2">
            <Stepper value={qte} onChange={setQte} labels={{ minus: "Moins", plus: "Plus", input: "Quantité" }} />
            <Select aria-label="Unité" value={unite} onChange={(e) => setUnite(e.target.value)} className="!w-32">
              {uniteOptions(unite).map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <Lab htmlFor="ed-rayon">Rayon</Lab>
          <Select id="ed-rayon" value={rayon} onChange={(e) => setRayon(e.target.value)}>
            {(rayons.includes(rayon) ? rayons : [rayon, ...rayons]).map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <Field label="Note (marque, taille…)">
          {(id) => <Input id={id} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Facultatif" />}
        </Field>
        <div>
          <Lab>Photo du produit</Lab>
          <PhotoField path={photo} dossier="photos" labelAjouter="Prendre une photo"
            onSaved={async (p) => { await definirPhoto(ligne.id, p); setPhoto(p); onDone(); }} />
        </div>
        <CheckRow checked={fav} onChange={setFav}>Produit favori</CheckRow>
        {autres.length > 0 && (
          <div>
            <Lab htmlFor="ed-vers">Déplacer vers un autre magasin</Lab>
            <div className="flex gap-2">
              <Select id="ed-vers" value={vers} onChange={(e) => setVers(e.target.value)}>
                <option value="">Choisir un magasin</option>
                {autres.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
              </Select>
              <Button disabled={!vers || busy} onClick={() => void run(() => deplacerLigne(ligne.id, vers), "Produit déplacé")}>Déplacer</Button>
            </div>
          </div>
        )}
      </div>
      <ErrorLine text={error} />
      <SheetFooter>
        <Button variant="primary" full disabled={!!problem || busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
        <Button variant="danger" full icon={Trash2} disabled={busy} onClick={() => setAskDelete(true)}>Supprimer</Button>
        <Button variant="ghost" full onClick={() => closeRef.current?.()}>Annuler</Button>
      </SheetFooter>
      {askDelete && (
        <Confirm danger title={`Supprimer ${ligne.nom} ?`} text="Le produit est retiré de la liste." yes="Supprimer" onYes={() => void run(() => supprimerLigne(ligne.id), "Produit supprimé")} onClose={() => setAskDelete(false)} />
      )}
    </Sheet>
  );
}

/** La liste d'un magasin : ajout rapide, favoris, produits en alerte au stock, produits classés par rayon. */
export function ListeMagasin({ id }: { id: string }) {
  const { list: magasins, error: mErr } = useMagasins();
  const [lignes, setLignes] = useState<Ligne[] | null>(null);
  const [articles, setArticles] = useState<Article[]>([]);
  const [props, setProps] = useState<Proposition[]>([]);
  const [error, setError] = useState("");
  const [nom, setNom] = useState("");
  const [qte, setQte] = useState(1);
  const [unite, setUnite] = useState("pièce");
  const [rayon, setRayon] = useState("Autre");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Ligne | null>(null);
  const nomRef = useRef<HTMLInputElement | null>(null);

  const reload = useCallback(() => {
    void Promise.all([listLignes(id), listArticles().catch(() => [] as Article[]), listPropositions(id).catch(() => [] as Proposition[])]).then(
      ([l, a, p]) => { setLignes(l); setArticles(a); setProps(p); setError(""); },
      (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger la liste."),
    );
  }, [id]);
  useEffect(() => { reload(); }, [reload]);

  const mag = magasins?.find((m) => m.id === id && !m.archive) ?? null;
  const header = (
    <div className="mb-2"><BackLink href="/courses" label="Retour à Courses" /></div>
  );
  if (mErr || error) return <>{header}<Alert tone="danger">{mErr || error}</Alert></>;
  if (!magasins || !lignes) return <>{header}<Skeleton /></>;
  if (!mag) return <>{header}<EmptyState icon={ShoppingBasket} title="Magasin introuvable" text="Ce magasin n'existe plus ou a été archivé." /></>;

  const aAcheter = lignes.filter((l) => l.statut === "a_acheter");
  const rayons = rayonsDe(mag);
  const groupes = grouperParRayon(lignes, rayons);
  const dansListe = lignes.map((l) => l.nom);
  const favoris = articles.filter((a) => a.favori && !dansListe.some((n) => normNom(n) === normNom(a.nom)));
  const sugg = nom.trim() ? suggestions(articles, nom, 5, dansListe) : [];
  const problem = validateLigne(nom, qte);
  const autres = magasins.filter((m) => !m.archive && m.id !== id);

  async function add(n: string, q: number, u: string, r: string, source: "manuelle" | "stock" = "manuelle") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await ajouterLigne({ magasinId: id, nom: cleanNom(n), qte: q, unite: u, rayon: r, source });
      showToast("Ajouté", "");
      reload();
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Pas ajouté", "");
    } finally {
      setBusy(false);
    }
  }
  const submit = async () => {
    if (problem) return;
    if (await add(nom, qte, unite, rayons.includes(rayon) ? rayon : "Autre")) {
      setNom(""); setQte(1); setUnite("pièce"); setRayon("Autre");
      nomRef.current?.focus();
    }
  };
  const pick = (a: Article) => {
    setNom(a.nom); setUnite(a.unite); setRayon(rayons.includes(a.rayon) ? a.rayon : "Autre"); setQte(1);
  };

  return (
    <>
      {header}
      <PageHeader
        title={mag.nom}
        subtitle={aAcheter.length ? `${aAcheter.length} ${aAcheter.length > 1 ? "produits" : "produit"} à acheter` : "Rien à acheter"}
        actions={aAcheter.length > 0 ? <ButtonLink href={`/courses/${id}/magasin`} variant="primary" icon={ShoppingBasket}>Faire les courses</ButtonLink> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="space-y-4 lg:col-start-2 lg:row-start-1 lg:self-start">
          <Card as="section" aria-label="Ajouter un produit">
            <CardHeader title="Ajouter un produit" />
            <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-3">
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field label="Produit">
                    {(fid, d) => (
                      <Input id={fid} ref={nomRef} aria-describedby={d} value={nom} maxLength={NOM_MAX} autoComplete="off" placeholder="Ex. Tomates" onChange={(e) => setNom(e.target.value)} />
                    )}
                  </Field>
                </div>
                <MicButton label="Dicter un produit" onText={(t) => {
                  const d = parseDictee(t);
                  setNom(d.nom);
                  if (d.qte) setQte(d.qte);
                  if (d.unite) setUnite(d.unite);
                }} />
              </div>
              {sugg.length > 0 && (
                <ul aria-label="Suggestions" className="flex flex-wrap gap-2">
                  {sugg.map((a) => (
                    <li key={a.id}><Chip on={false} onClick={() => pick(a)}>{a.favori && <Star aria-hidden size={14} />}{a.nom}</Chip></li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Stepper value={qte} onChange={setQte} labels={{ minus: "Moins", plus: "Plus", input: "Quantité" }} />
                <Select aria-label="Unité" value={unite} onChange={(e) => setUnite(e.target.value)} className="!w-32">
                  {uniteOptions(unite).map((u) => <option key={u} value={u}>{u}</option>)}
                </Select>
              </div>
              <div>
                <Lab htmlFor="add-rayon">Rayon</Lab>
                <Select id="add-rayon" value={rayons.includes(rayon) ? rayon : "Autre"} onChange={(e) => setRayon(e.target.value)}>
                  {rayons.map((r) => <option key={r} value={r}>{r}</option>)}
                </Select>
              </div>
              <Button type="submit" variant="primary" full icon={Plus} disabled={!!problem || busy}>Ajouter à la liste</Button>
            </form>
          </Card>

          {favoris.length > 0 && (
            <Card as="section" aria-label="Favoris">
              <CardHeader title="Favoris" />
              <ul className="flex flex-wrap gap-2">
                {favoris.slice(0, 12).map((a) => (
                  <li key={a.id}>
                    <Chip on={false} disabled={busy} onClick={() => void add(a.nom, 1, a.unite, rayons.includes(a.rayon) ? a.rayon : "Autre")}><Star aria-hidden size={14} />{a.nom}</Chip>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {props.length > 0 && (
            <Card as="section" aria-label="Produits en alerte au stock">
              <CardHeader title="En alerte au stock" />
              <ul className="mb-3 space-y-1 text-body text-fg">
                {props.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words">{p.nom}</span>
                    <span className="shrink-0 text-muted tnum">{fmtQte(p.qte)} {p.unite}</span>
                  </li>
                ))}
              </ul>
              <Button full icon={PackagePlus} disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  const n = await ajouterPropositions(id, props.map((p) => p.id));
                  showToast(n > 0 ? `${n} ${n > 1 ? "produits ajoutés" : "produit ajouté"}` : "Rien à ajouter", "");
                  reload();
                } catch (e) {
                  showToast(e instanceof Error ? e.message : "Pas ajouté", "");
                }
                setBusy(false);
              }}>Tout ajouter à la liste</Button>
            </Card>
          )}
        </div>

        <div className="lg:col-start-1 lg:row-start-1">
          {lignes.length === 0 ? (
            <EmptyState icon={ShoppingBasket} title="Liste vide" text="Ajoute les produits à acheter chez ce magasin." />
          ) : (
            <div className="space-y-4">
              {groupes.map((g) => (
                <Card as="section" key={g.rayon} aria-label={g.rayon} pad={false}>
                  <h2 className="px-4 pt-4 text-small font-semibold uppercase tracking-wide text-muted md:px-5">{g.rayon}</h2>
                  <ul className="divide-y divide-hairline">
                    {g.lignes.map((l) => (
                      <li key={l.id}>
                        <button type="button" onClick={() => setEdit(l)} aria-label={`Modifier ${l.nom}`} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-surface-2 md:px-5">
                          <span className="min-w-0 flex-1">
                            <span className="block break-words text-body font-medium text-fg">{l.nom}</span>
                            {l.note && <span className="block break-words text-small text-muted">{l.note}</span>}
                            {l.reporte && <span className="mt-0.5 inline-block"><Badge tone="warn">Reporté</Badge></span>}
                          </span>
                          {l.photoPath && <Photo path={l.photoPath} alt="" className="size-10 shrink-0" />}
                          <span className="shrink-0 text-body text-muted tnum">{fmtQte(l.qte)} {l.unite}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
      {edit && (
        <EditSheet
          ligne={edit}
          magasin={mag}
          autres={autres}
          favori={articles.some((a) => a.favori && normNom(a.nom) === normNom(edit.nom))}
          onDone={reload}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}
