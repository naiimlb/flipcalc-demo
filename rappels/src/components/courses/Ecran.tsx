"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ClipboardCheck, CloudOff, History, MoreHorizontal, Receipt, Settings, Settings2, ShoppingBasket, ShoppingCart, Store } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Badge, ButtonLink, Button, Card, EmptyState, IconButton, Progress } from "@/components/ui";
import { Ajout, useAideAjout, type NouveauProduit } from "@/components/courses/Ajout";
import { LigneCourses, LignePanier, LignePreparer, LigneRevoir } from "@/components/courses/LigneCourses";
import { Modifier } from "@/components/courses/Modifier";
import { PasTrouve, type Resultat } from "@/components/courses/PasTrouve";
import { Resume } from "@/components/courses/Resume";
import { UndoBar } from "@/components/ui/UndoBar";
import { RAYONS_PAR_DEFAUT, grouperParRayon, magasinDuJour, pasDe, progression, triMagasins, type Ligne, type Magasin } from "@/lib/courses";
import { listSorties } from "@/lib/courses-data";
import { newId } from "@/lib/courses-offline";
import { ecrireDernier, ecrireEnCourses, enqueue, lireDernier, lireEnCourses, noterRecent, useCourses } from "@/lib/courses-store";
import { vibrer } from "@/lib/haptics";
import { useAppState } from "@/lib/store";
import { showUndo } from "@/lib/undo";
import { useWakeLock } from "@/lib/wake-lock";

const REVOIR = ["partiel", "introuvable", "rupture", "trop_cher"];
const at = () => new Date().toISOString();
const BTN = "press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-control border px-4 text-body transition-colors duration-[var(--dur-fast)]";

/** Petite phrase d'aide : visible jusqu'à la première réussite, puis plus jamais (jamais bloquante). */
function useAide(cle: string): [boolean, () => void] {
  const [vue, setVue] = useState(false);
  useEffect(() => {
    try { void Promise.resolve().then(() => setVue(localStorage.getItem(cle) !== "1")); } catch { /* rien */ }
  }, [cle]);
  return [vue, () => { setVue(false); try { localStorage.setItem(cle, "1"); } catch { /* rien */ } }];
}

/** Menu du responsable : tout ce qui n'est pas « faire les courses » (résumés, dépenses, journal, magasins). */
function Menu({ onClose, aTraiter }: { onClose: () => void; aTraiter: number }) {
  const item = "press flex min-h-14 items-center gap-3 rounded-control px-3 text-body font-medium text-fg hover:bg-surface-2";
  return (
    <Sheet label="Menu des courses" onClose={onClose}>
      <h2 className="text-title font-semibold text-fg">Plus</h2>
      <nav aria-label="Courses" className="mt-3 space-y-1">
        <Link href="/courses/comptes-rendus" className={item}><ClipboardCheck aria-hidden size={20} className="text-muted" /><span className="flex-1">Résumés des courses</span>{aTraiter > 0 && <Badge tone="warn">{aTraiter} à traiter</Badge>}</Link>
        <Link href="/courses/depenses" className={item}><Receipt aria-hidden size={20} className="text-muted" /><span className="flex-1">Dépenses</span></Link>
        <Link href="/courses/journal" className={item}><History aria-hidden size={20} className="text-muted" /><span className="flex-1">Journal</span></Link>
        <Link href="/courses/magasins" className={item}><Settings2 aria-hidden size={20} className="text-muted" /><span className="flex-1">Gérer les magasins</span></Link>
      </nav>
    </Sheet>
  );
}

/**
 * L'écran Courses : une seule page, deux états qui partagent les mêmes données.
 *  - Préparer : on ajoute des produits (champ fixe en haut) et on règle les quantités ; un gros bouton « Commencer les courses ».
 *  - En courses : un rond pour « acheté », « Pas trouvé » à côté, « Terminer » en bas ; tout s'enregistre sans bouton.
 */
export function CoursesEcran({ magasinId, demarrer }: { magasinId?: string; demarrer?: boolean }) {
  const app = useAppState();
  const v = useCourses();
  const responsable = app?.profile.role === "responsable";
  const inputRef = useRef<HTMLInputElement>(null);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [edit, setEdit] = useState<Ligne | null>(null);
  const [pas, setPas] = useState<Ligne | null>(null);
  const [fin, setFin] = useState(false);
  const [menu, setMenu] = useState(false);
  const [aTraiter, setATraiter] = useState(0);
  const [aideAjout, finAideAjout] = useAideAjout();
  const [aideCoche, finAideCoche] = useAide("hb-courses-aide-coche");
  const repris = useRef(false);

  const actifs = useMemo(() => triMagasins((v.magasins ?? []).filter((m) => !m.archive)), [v.magasins]);
  const lignes = v.lignes;
  const jour = useMemo(() => (v.pret && lignes ? magasinDuJour(actifs, lignes, lireDernier()) : null), [v.pret, actifs, lignes]);
  const valide = (id: string | null | undefined) => (id && actifs.some((m) => m.id === id) ? id : null);
  const courantId = valide(enCours) ?? valide(choisi) ?? valide(magasinId) ?? jour;
  const magasin: Magasin | null = actifs.find((m) => m.id === courantId) ?? null;

  // Reprise : après un rechargement (téléphone verrouillé, app fermée), on revient « en courses » au même endroit.
  useEffect(() => {
    if (!v.pret || repris.current) return;
    repris.current = true;
    void Promise.resolve().then(() => {
      const memo = lireEnCourses();
      if (demarrer && valide(magasinId ?? jour)) { setEnCours(valide(magasinId ?? jour)); return; }
      if (memo && valide(memo)) setEnCours(memo);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.pret]);
  useEffect(() => {
    if (!responsable) return;
    void listSorties().then((l) => setATraiter(l.reduce((n, s) => n + s.aTraiter, 0)), () => setATraiter(0));
  }, [responsable]);

  const wake = useWakeLock(enCours !== null);

  const mesLignes = useMemo(() => (lignes && magasin ? lignes.filter((l) => l.magasinId === magasin.id) : []), [lignes, magasin]);
  const parMagasin = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of lignes ?? []) if (l.statut === "a_acheter") c[l.magasinId] = (c[l.magasinId] ?? 0) + 1;
    return c;
  }, [lignes]);
  const aAcheter = useMemo(() => mesLignes.filter((l) => l.statut === "a_acheter"), [mesLignes]);
  const revoir = useMemo(() => mesLignes.filter((l) => REVOIR.includes(l.statut)), [mesLignes]);
  const panier = useMemo(() => mesLignes.filter((l) => l.statut === "achete").reverse(), [mesLignes]);
  const rayons = useMemo(() => (magasin && magasin.rayons.length ? magasin.rayons : [...RAYONS_PAR_DEFAUT]), [magasin]);
  const groupes = useMemo(() => grouperParRayon(aAcheter, rayons), [aAcheter, rayons]);
  const prog = progression(mesLignes);
  const favoriNoms = useMemo(() => v.articles.filter((a) => a.favori).map((a) => a.nom), [v.articles]);

  // ------------------------------------------------------------------------------------------------ gestes ---
  const annulerLigne = useCallback((id: string) => enqueue({ id: newId(), at: at(), t: "annule", ligne: id }), []);
  const onAchete = useCallback((l: Ligne) => {
    vibrer(10);
    finAideCoche();
    enqueue({ id: newId(), at: at(), t: "achete", ligne: l.id });
    showUndo(`${l.nom} : acheté`, () => annulerLigne(l.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annulerLigne]);
  const onRemettre = useCallback((l: Ligne) => { vibrer(10); annulerLigne(l.id); }, [annulerLigne]);
  const onQte = useCallback((l: Ligne, sens: 1 | -1) => {
    const qte = Math.max(pasDe(l.unite), Math.round((l.qte + sens * pasDe(l.unite)) * 100) / 100);
    enqueue({ id: newId(), at: at(), t: "modifie", ligne: l.id, nom: l.nom, qte, unite: l.unite, rayon: l.rayon, note: l.note });
  }, []);
  const onPasChoix = (l: Ligne, r: Resultat) => {
    vibrer(10);
    enqueue(r.action);
    showUndo(`${l.nom} : ${r.texte}`, () => annulerLigne(l.id));
  };
  const onAjouter = (p: NouveauProduit) => {
    if (!magasin) return;
    vibrer(10);
    finAideAjout();
    const id = newId();
    enqueue({ id: newId(), at: at(), t: "ajout", ligne: id, magasin: magasin.id, nom: p.nom, qte: p.qte, unite: p.unite, rayon: p.rayon, source: enCours ? "oubli" : "manuelle" });
    noterRecent({ nom: p.nom, unite: p.unite, rayon: p.rayon, magasinId: magasin.id });
    showUndo(`${p.nom} ajouté`, () => enqueue({ id: newId(), at: at(), t: "supprime", ligne: id }));
  };
  const choisirMagasin = (id: string) => { setChoisi(id); ecrireDernier(id); };
  const commencer = () => {
    if (!magasin) return;
    vibrer(15);
    ecrireDernier(magasin.id);
    ecrireEnCourses(magasin.id);
    setEnCours(magasin.id);
    window.scrollTo?.({ top: 0 });
  };
  const quitter = () => { ecrireEnCourses(null); setEnCours(null); };

  // ------------------------------------------------------------------------------------------ accès / vides ---
  if (!app) return <Skeleton />;
  if (!v.info) return <Skeleton />;
  if (v.info.hors) {
    return (
      <>
        <h1 className="mb-3 text-heading font-semibold text-fg">Courses</h1>
        <Alert tone="warn">Pas de réseau. Ouvre Courses une première fois avec du réseau : ensuite la liste restera sur ce téléphone, même sans réseau.</Alert>
      </>
    );
  }
  if (!v.info.actif) {
    return (
      <>
        <h1 className="mb-3 text-heading font-semibold text-fg">Courses</h1>
        <EmptyState
          icon={ShoppingCart}
          title={responsable ? "Courses n'est pas activé" : "Courses n'est pas ouvert à ton compte"}
          text={responsable ? "Active le module Courses dans l'administration du resto." : "Demande à ton responsable de t'y donner accès."}
        >
          {responsable && <ButtonLink href="/admin" variant="primary" icon={Settings}>Administration</ButtonLink>}
        </EmptyState>
      </>
    );
  }
  if (!v.pret) return <><h1 className="mb-3 text-heading font-semibold text-fg">Courses</h1>{v.erreur ? <Alert tone="danger">{v.erreur}</Alert> : <Skeleton />}</>;
  if (!magasin) {
    return (
      <>
        <h1 className="mb-3 text-heading font-semibold text-fg">Courses</h1>
        <EmptyState icon={Store} title="Aucun magasin" text={responsable ? "Ajoute un magasin pour commencer ta liste." : "Demande à ton responsable d'en ajouter un."}>
          {responsable && <ButtonLink href="/courses/magasins" variant="primary" icon={Settings2}>Ajouter un magasin</ButtonLink>}
        </EmptyState>
      </>
    );
  }

  const enCourses = enCours === magasin.id;
  const rien = mesLignes.length === 0;
  const hint = v.horsLigne ? <p role="status" className="mb-3 flex items-center gap-2 rounded-control border border-hairline bg-surface px-3 py-2 text-small text-muted"><CloudOff aria-hidden size={16} className="shrink-0" />Pas de réseau. Tes achats sont gardés et partiront tout seuls.</p> : null;

  const sections = (
    <div className="space-y-4">
      {rien && (
        <EmptyState icon={ShoppingBasket} title="Rien à acheter pour l'instant" text="Écris un produit en haut pour le mettre dans la liste.">
          <Button variant="primary" className="press !min-h-12" onClick={() => inputRef.current?.focus()}>Ajouter un produit</Button>
        </EmptyState>
      )}
      {!rien && aAcheter.length === 0 && enCourses && <p className="rounded-card border border-hairline bg-surface px-4 py-3 text-body text-fg" role="status">Tout est pris. Touche Terminer pour envoyer le résumé.</p>}
      {groupes.map((g) => (
        <section key={g.rayon} aria-label={g.rayon}>
          <h2 className="mb-1 px-1 text-[0.9375rem] font-semibold text-muted">{g.rayon}</h2>
          <Card pad={false}>
            <ul className="divide-y divide-hairline">
              {g.lignes.map((l) => (enCourses
                ? <LigneCourses key={l.id} l={l} onAchete={onAchete} onPas={setPas} />
                : <LignePreparer key={l.id} l={l} onEdit={setEdit} onQte={onQte} />))}
            </ul>
          </Card>
        </section>
      ))}
      {revoir.length > 0 && (
        <section aria-label="À revoir">
          <h2 className="mb-1 px-1 text-[0.9375rem] font-semibold text-muted">À revoir ({revoir.length})</h2>
          <Card pad={false}><ul className="divide-y divide-hairline">{revoir.map((l) => <LigneRevoir key={l.id} l={l} onRemettre={onRemettre} />)}</ul></Card>
        </section>
      )}
      {panier.length > 0 && (
        <section aria-label="Dans le panier" data-section="panier">
          <h2 className="mb-1 px-1 text-[0.9375rem] font-semibold text-muted">Dans le panier ({panier.length})</h2>
          <Card pad={false}><ul className="divide-y divide-hairline">{panier.map((l) => <LignePanier key={l.id} l={l} onRemettre={onRemettre} />)}</ul></Card>
        </section>
      )}
    </div>
  );

  const ajout = (
    <Ajout magasin={magasin} rayons={rayons} lignes={mesLignes} articles={v.articles} recents={v.recents} compact={enCourses} aide={aideAjout && !enCourses} inputRef={inputRef} onAjouter={onAjouter} />
  );

  return (
    <div className="mx-auto w-full md:max-w-none">
      {enCourses ? (
        <div className="mx-auto w-full max-w-[720px]">
          <header className="mb-2 flex items-center gap-3">
            <IconButton icon={ChevronLeft} label="Retour à la liste" onClick={quitter} className="press !size-12 border border-hairline-strong bg-surface" />
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-heading font-semibold leading-tight text-fg">{magasin.nom}</h1>
              <p className="text-body text-muted tnum" aria-live="polite">{prog.fait} sur {prog.total}</p>
            </div>
          </header>
          <Progress value={prog.pct} label="Avancement des courses" />
          <div className="mt-3">{hint}</div>
          {wake === "nope" && <p className="mb-2 text-caption text-subtle">Garde l&apos;écran allumé depuis les réglages du téléphone.</p>}
          <div className="sticky top-0 z-20 -mx-4 mb-3 bg-bg/95 px-4 pb-2 pt-1 backdrop-blur">{ajout}</div>
          {aideCoche && aAcheter.length > 0 && <p className="mb-3 text-small text-subtle">Touche le rond pour cocher. Touche « Pas trouvé » si tu ne le trouves pas.</p>}
          {sections}
        </div>
      ) : (
        <>
          <header className="mb-3 flex items-center gap-2">
            <h1 className="min-w-0 flex-1 text-heading font-semibold text-fg">Courses</h1>
            {responsable && (
              <span className="relative shrink-0">
                <IconButton icon={MoreHorizontal} label={aTraiter > 0 ? `Plus : résumés (${aTraiter} à traiter), dépenses, magasins` : "Plus : résumés, dépenses, magasins"} onClick={() => setMenu(true)} className="press !size-12 border border-hairline-strong bg-surface" />
                {aTraiter > 0 && <span aria-hidden className="absolute right-1 top-1 size-3 rounded-full border-2 border-bg bg-warn" />}
              </span>
            )}
          </header>
          {actifs.length > 1 && (
            <ul aria-label="Magasins" className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
              {actifs.map((m) => {
                const on = m.id === magasin.id;
                return (
                  <li key={m.id} className="shrink-0">
                    <button type="button" aria-pressed={on} onClick={() => choisirMagasin(m.id)} className={`${BTN} ${on ? "border-accent bg-accent-soft font-semibold text-fg" : "border-hairline-strong bg-surface text-muted hover:bg-surface-2 hover:text-fg"}`}>
                      {m.nom}{(parMagasin[m.id] ?? 0) > 0 && <span className="tnum text-muted"> · {parMagasin[m.id]}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {actifs.length === 1 && <p className="mb-3 text-body text-muted">{magasin.nom}</p>}
          {hint}
          <div className="md:grid md:grid-cols-[minmax(0,1fr)_22rem] md:gap-6">
            <div className="sticky top-0 z-20 -mx-4 mb-3 bg-bg/95 px-4 pb-2 pt-1 backdrop-blur md:static md:col-start-2 md:row-start-1 md:m-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
              <div className="md:sticky md:top-4">{ajout}</div>
            </div>
            <div className="md:col-start-1 md:row-start-1">{sections}</div>
          </div>
        </>
      )}

      {/* Posés dans la coque de l'app (hors de la page) : la page entre avec une animation (transform) qui, sinon, ferait de « fixé en bas » un « en bas de la page ». */}
      {createPortal(<>
      <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-bg/95 backdrop-blur md:left-[var(--sidebar-w)]">
        <div className="mx-auto w-full max-w-[720px] px-4 py-2">
          {enCourses ? (
            <Button variant="primary" full className="press !min-h-14 !text-[1.125rem]" disabled={mesLignes.length === 0} onClick={() => setFin(true)}>Terminer · {prog.fait} sur {prog.total}</Button>
          ) : (
            <Button variant="primary" full className="press !min-h-14 !text-[1.125rem]" disabled={aAcheter.length === 0} onClick={commencer}>Commencer les courses{aAcheter.length > 0 ? ` (${aAcheter.length})` : ""}</Button>
          )}
        </div>
      </div>

        <UndoBar />
      </>, document.querySelector(".app-shell") ?? document.body)}
      {menu && <Menu aTraiter={aTraiter} onClose={() => setMenu(false)} />}
      {edit && <Modifier ligne={edit} magasin={magasin} rayons={rayons} autres={actifs.filter((m) => m.id !== magasin.id)} favoriNoms={favoriNoms} onClose={() => setEdit(null)} />}
      {pas && <PasTrouve ligne={pas} onChoix={(r) => onPasChoix(pas, r)} onClose={() => setPas(null)} />}
      {fin && <Resume magasin={magasin} lignes={mesLignes} responsable={!!responsable} onClose={() => setFin(false)} onFini={() => { setFin(false); quitter(); }} />}
    </div>
  );
}
