"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, CloudOff, Euro, MoreHorizontal, Plus, ShoppingBasket, Sun, Undo2 } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { ErrorLine, Lab, Stepper } from "@/components/stock/bits";
import { Alert, BackLink, Badge, Button, Card, EmptyState, Input, Progress } from "@/components/ui";
import { MicButton } from "@/components/courses/Dictee";
import { Photo } from "@/components/courses/PhotoField";
import { useMagasins } from "@/components/courses/Magasins";
import { NOM_MAX, RAYONS_PAR_DEFAUT, cleanNom, fmtQte, grouperParRayon, parseDictee, parseNombre, progression, validateLigne, type Ligne, type Magasin } from "@/lib/courses";
import { appliquerActions, listLignes } from "@/lib/courses-data";
import {
  ajouterFile, appliquerFile, chargerCopie, chargerFile, cleCopie, cleFile, envoyerFile, newId, retirerFile, sauverCopie, type CAction, type KV,
} from "@/lib/courses-offline";
import { useAppState } from "@/lib/store";

const kv = (): KV | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

/** Garde l'écran allumé pendant les courses (là où le téléphone sait le faire) ; redemandé au retour sur l'application. */
function useWakeLock(): "on" | "off" | "nope" {
  const [state, setState] = useState<"on" | "off" | "nope">(() => (typeof navigator !== "undefined" && "wakeLock" in navigator ? "off" : "nope"));
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void>; addEventListener: (e: "release", f: () => void) => void }> } };
    if (!nav.wakeLock) return;
    let sentinel: Awaited<ReturnType<NonNullable<typeof nav.wakeLock>["request"]>> | null = null;
    let dead = false;
    const ask = () => {
      void nav.wakeLock!.request("screen").then(
        (s) => { if (dead) { void s.release(); return; } sentinel = s; s.addEventListener("release", () => setState("off")); setState("on"); },
        () => setState("off"),
      );
    };
    ask();
    const vis = () => { if (document.visibilityState === "visible" && !dead) ask(); };
    document.addEventListener("visibilitychange", vis);
    return () => { dead = true; document.removeEventListener("visibilitychange", vis); void sentinel?.release(); };
  }, []);
  return state;
}

/**
 * Données du mode magasin : copie locale de la liste + file d'actions. Tout s'affiche tout de suite (copie + gestes en attente),
 * l'envoi se fait en arrière-plan, au retour du réseau ou de l'application ; rien n'est perdu si le réseau coupe en plein envoi.
 */
export function useModeMagasin(magasinId: string) {
  const userId = useAppState()?.profile.id ?? null;
  const [base, setBase] = useState<Ligne[] | null>(null);
  const [file, setFile] = useState<CAction[]>([]);
  const [horsLigne, setHorsLigne] = useState(false);
  const [error, setError] = useState("");
  const flushing = useRef(false);
  const fileRef = useRef<CAction[]>([]);
  const fileKey = userId ? cleFile(userId, magasinId) : null;
  const copieKey = userId ? cleCopie(userId, magasinId) : null;

  const sync = useCallback(async () => {
    if (!fileKey || !copieKey || flushing.current) return;
    flushing.current = true;
    const store = kv();
    try {
      const pending = store ? chargerFile(store, fileKey) : fileRef.current;
      const r = await envoyerFile(pending, appliquerActions, (ids) => {
        fileRef.current = fileRef.current.filter((a) => !ids.includes(a.id));
        if (store) retirerFile(store, fileKey, ids);
        setFile(fileRef.current);
      });
      if (r.echec) { setHorsLigne(true); return; }
      const fresh = await listLignes(magasinId);
      setBase(fresh);
      setHorsLigne(false);
      setError("");
      if (store) sauverCopie(store, copieKey, fresh);
    } catch (e) {
      setHorsLigne(true);
      if (e instanceof Error && !/réseau/i.test(e.message)) setError(e.message);
    } finally {
      flushing.current = false;
    }
  }, [fileKey, copieKey, magasinId]);

  // Au départ : la copie et la file gardées sur ce téléphone s'affichent tout de suite, puis on se met à jour.
  useEffect(() => {
    if (!fileKey || !copieKey) return;
    const store = kv();
    const copie = store ? chargerCopie(store, copieKey) : null;
    const f = store ? chargerFile(store, fileKey) : [];
    fileRef.current = f;
    void Promise.resolve().then(() => {
      setFile(f);
      if (copie) setBase(copie.lignes);
      return sync();
    });
  }, [fileKey, copieKey, sync]);

  useEffect(() => {
    const go = () => void sync();
    const vis = () => { if (document.visibilityState === "visible") go(); };
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", vis);
    const t = window.setInterval(() => { if (fileRef.current.length) go(); }, 15000);
    return () => { window.removeEventListener("online", go); document.removeEventListener("visibilitychange", vis); window.clearInterval(t); };
  }, [sync]);

  const enqueue = useCallback((a: CAction) => {
    if (!fileKey) return;
    const store = kv();
    const f = store ? ajouterFile(store, fileKey, a) : [...fileRef.current, a];
    fileRef.current = f;
    setFile(f);
    void sync();
  }, [fileKey, sync]);

  const lignes = useMemo(() => (base ? appliquerFile(base, file) : null), [base, file]);
  return { lignes, enAttente: file.length, horsLigne, error, enqueue, sync };
}

const at = () => new Date().toISOString();

/** Feuille « Autres choix » pour un produit : acheté en partie, introuvable, rupture, trop cher, remplacé. */
function ChoixSheet({ ligne, onAct, onClose }: { ligne: Ligne; onAct: (a: CAction) => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [mode, setMode] = useState<null | "partiel" | "trop_cher" | "remplace">(null);
  const [qte, setQte] = useState(Math.max(0.5, Math.floor(ligne.qte / 2) || 1));
  const [prix, setPrix] = useState("");
  const [par, setPar] = useState("");
  const done = (a: CAction) => { onAct(a); closeRef.current?.(); };
  const BIG = "!min-h-14";
  return (
    <Sheet label={`Choix pour ${ligne.nom}`} onClose={onClose} closeRef={closeRef}>
      <h2 className="break-words text-title font-semibold text-fg">{ligne.nom}</h2>
      <p className="text-body text-muted">À acheter : {fmtQte(ligne.qte)} {ligne.unite}</p>
      {ligne.photoPath && <Photo path={ligne.photoPath} alt={`Photo : ${ligne.nom}`} className="mt-3 max-h-48 w-full" />}
      <div className="mt-4 space-y-2">
        {mode === null && (
          <>
            <Button full className={BIG} onClick={() => setMode("partiel")}>Acheté en partie</Button>
            <Button full className={BIG} onClick={() => done({ id: newId(), at: at(), t: "introuvable", ligne: ligne.id })}>Introuvable</Button>
            <Button full className={BIG} onClick={() => done({ id: newId(), at: at(), t: "rupture", ligne: ligne.id })}>En rupture</Button>
            <Button full className={BIG} onClick={() => setMode("trop_cher")}>Trop cher</Button>
            <Button full className={BIG} onClick={() => setMode("remplace")}>J&apos;ai pris autre chose</Button>
          </>
        )}
        {mode === "partiel" && (
          <div>
            <Lab>Quantité achetée ({ligne.unite})</Lab>
            <Stepper value={qte} step={ligne.qte >= 10 ? 1 : 0.5} onChange={setQte} labels={{ minus: "Moins", plus: "Plus", input: "Quantité achetée" }} />
            <Button variant="primary" full className={`${BIG} mt-4`} disabled={!(qte > 0)} onClick={() => done({ id: newId(), at: at(), t: "partiel", ligne: ligne.id, qte })}>Valider</Button>
          </div>
        )}
        {mode === "trop_cher" && (
          <div>
            <Lab htmlFor="cm-prix">Prix vu (facultatif)</Lab>
            <Input id="cm-prix" inputMode="decimal" placeholder="Ex. 4,90" value={prix} onChange={(e) => setPrix(e.target.value)} />
            <Button variant="primary" full className={`${BIG} mt-4`} disabled={!!prix.trim() && parseNombre(prix) === null} onClick={() => done({ id: newId(), at: at(), t: "trop_cher", ligne: ligne.id, prix: prix.trim() ? parseNombre(prix) : null })}>Valider</Button>
          </div>
        )}
        {mode === "remplace" && (
          <div>
            <Lab htmlFor="cm-par">Produit pris à la place</Lab>
            <Input id="cm-par" value={par} maxLength={80} placeholder="Ex. Tomates grappe" onChange={(e) => setPar(e.target.value)} />
            <Button variant="primary" full className={`${BIG} mt-4`} disabled={!par.trim()} onClick={() => done({ id: newId(), at: at(), t: "remplace", ligne: ligne.id, par: par.trim() })}>Valider</Button>
          </div>
        )}
      </div>
      <SheetFooter>
        <Button variant="ghost" full onClick={() => (mode ? setMode(null) : closeRef.current?.())}>{mode ? "Retour" : "Fermer"}</Button>
      </SheetFooter>
    </Sheet>
  );
}

/** Feuille « Prix payé » : le prix est envoyé au responsable seulement (jamais relu par les employés). */
function PrixSheet({ ligne, onAct, onClose }: { ligne: Ligne; onAct: (a: CAction) => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [prix, setPrix] = useState("");
  const valide = prix.trim() !== "" && parseNombre(prix) !== null;
  return (
    <Sheet label={`Prix payé pour ${ligne.nom}`} onClose={onClose} closeRef={closeRef}>
      <h2 className="break-words text-title font-semibold text-fg">Prix payé</h2>
      <p className="break-words text-body text-muted">{ligne.nom} · {fmtQte(ligne.qte)} {ligne.unite}</p>
      <div className="mt-4">
        <Lab htmlFor="px-prix">Total payé pour ce produit (€)</Lab>
        <Input id="px-prix" inputMode="decimal" placeholder="Ex. 12,50" value={prix} onChange={(e) => setPrix(e.target.value)} />
        <p className="mt-1 text-caption text-subtle">Seul le responsable voit les prix.</p>
      </div>
      <SheetFooter>
        <Button variant="primary" full className="!min-h-14" disabled={!valide} onClick={() => { onAct({ id: newId(), at: at(), t: "prix", ligne: ligne.id, prix: parseNombre(prix) }); closeRef.current?.(); }}>Enregistrer le prix</Button>
        <Button variant="ghost" full onClick={() => closeRef.current?.()}>Annuler</Button>
      </SheetFooter>
    </Sheet>
  );
}

const STATUT_LABEL: Record<string, string> = { partiel: "En partie", introuvable: "Introuvable", rupture: "En rupture", trop_cher: "Trop cher" };

/** Mode magasin : grand, simple, à une main. Les achats s'enregistrent même sans réseau. */
export function MagasinMode({ id, terminer }: { id: string; terminer?: (m: Magasin, lignes: Ligne[], enAttente: number, sync: () => Promise<void>) => React.ReactNode }) {
  const { list: magasins, error: mErr } = useMagasins();
  const { lignes, enAttente, horsLigne, error, enqueue, sync } = useModeMagasin(id);
  const wake = useWakeLock();
  const [choix, setChoix] = useState<Ligne | null>(null);
  const [oubli, setOubli] = useState("");
  const [oubliQte, setOubliQte] = useState<{ qte: number; unite: string } | null>(null); // lu par la dictée (« deux kilos de… »)
  const [oubliErr, setOubliErr] = useState("");
  const [prixDe, setPrixDe] = useState<Ligne | null>(null);
  const [prixNotes, setPrixNotes] = useState<string[]>([]);

  const mag = magasins?.find((m) => m.id === id && !m.archive) ?? null;
  const header = <div className="mb-2"><BackLink href={`/courses/${id}`} label="Retour à la liste" /></div>;
  if (!lignes) {
    if (mErr || error) return <>{header}<Alert tone="danger">{mErr || error}</Alert></>;
    if (horsLigne) return <>{header}<Alert tone="warn">Pas de réseau. Ouvre d&apos;abord cette liste une fois avec du réseau pour la garder sur ce téléphone.</Alert></>;
    return <>{header}<Skeleton /></>;
  }
  const nomMagasin = mag?.nom ?? "Courses";
  const rayons = mag && mag.rayons.length ? mag.rayons : [...RAYONS_PAR_DEFAUT];
  const prog = progression(lignes);
  const faire = lignes.filter((l) => l.statut === "a_acheter");
  const signales = lignes.filter((l) => ["partiel", "introuvable", "rupture", "trop_cher"].includes(l.statut));
  const achetes = lignes.filter((l) => l.statut === "achete");
  const groupes = grouperParRayon(faire, rayons);
  const act = (a: CAction) => enqueue(a);
  const annuler = (l: Ligne) => act({ id: newId(), at: at(), t: "annule", ligne: l.id });
  const addOubli = () => {
    const p = validateLigne(oubli, oubliQte?.qte ?? 1);
    if (p) { setOubliErr(p); return; }
    setOubliErr("");
    act({ id: newId(), at: at(), t: "ajout", ligne: newId(), magasin: id, nom: cleanNom(oubli), qte: oubliQte?.qte ?? 1, unite: oubliQte?.unite ?? "pièce", rayon: "Autre" });
    setOubli("");
    setOubliQte(null);
  };

  return (
    <>
      <div className="sticky top-0 z-10 -mx-4 mb-3 border-b border-hairline bg-bg/95 px-4 pb-3 pt-2 backdrop-blur md:-mx-6 md:px-6">
        <div className="flex items-center gap-3">
          <BackLink href={`/courses/${id}`} label="Retour à la liste" />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-heading font-semibold text-fg">{nomMagasin}</h1>
            <p className="text-small text-muted tnum" aria-live="polite">{prog.fait} sur {prog.total}</p>
          </div>
        </div>
        <div className="mt-2"><Progress value={prog.pct} label="Avancement des courses" /></div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {wake === "on" && <Badge tone="ok"><Sun aria-hidden size={12} />Écran maintenu allumé</Badge>}
          {wake === "nope" && <span className="text-caption text-subtle">Garde l&apos;écran allumé depuis les réglages du téléphone.</span>}
          {(horsLigne || enAttente > 0) && (
            <Badge tone="warn"><CloudOff aria-hidden size={12} />{enAttente > 0 ? `${enAttente} ${enAttente > 1 ? "gestes" : "geste"} à envoyer` : "Hors ligne"}</Badge>
          )}
        </div>
      </div>

      <Card as="section" aria-label="Ajouter un oubli" className="mb-4">
        <form onSubmit={(e) => { e.preventDefault(); addOubli(); }} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Input aria-label="Produit oublié" value={oubli} maxLength={NOM_MAX} autoComplete="off" placeholder="Ajouter un oubli" onChange={(e) => { setOubli(e.target.value); setOubliQte(null); setOubliErr(""); }} />
            {oubliQte && <p className="mt-1 text-small text-muted tnum">Quantité : {fmtQte(oubliQte.qte)} {oubliQte.unite}</p>}
            <ErrorLine text={oubliErr} />
          </div>
          <MicButton label="Dicter un oubli" onText={(t) => {
            const d = parseDictee(t);
            setOubli(d.nom);
            setOubliQte(d.qte ? { qte: d.qte, unite: d.unite ?? "pièce" } : null);
            setOubliErr("");
          }} />
          <Button type="submit" variant="secondary" icon={Plus}>Ajouter</Button>
        </form>
      </Card>

      {lignes.length === 0 && <EmptyState icon={ShoppingBasket} title="Liste vide" text="Rien à acheter dans ce magasin." />}

      <div className="space-y-4">
        {groupes.map((g) => (
          <Card as="section" key={g.rayon} aria-label={g.rayon} pad={false}>
            <h2 className="px-4 pt-4 text-small font-semibold uppercase tracking-wide text-muted">{g.rayon}</h2>
            <ul className="divide-y divide-hairline">
              {g.lignes.map((l) => (
                <li key={l.id} className="flex items-center gap-2 px-3 py-2">
                  <button type="button" onClick={() => setChoix(l)} aria-label={`Autres choix pour ${l.nom}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-heading font-medium text-fg">{l.nom}{l.photoPath && <Camera aria-label="Photo disponible" size={16} className="ml-2 inline text-subtle" />}</span>
                      <span className="block text-body text-muted tnum">{fmtQte(l.qte)} {l.unite}{l.note ? ` · ${l.note}` : ""}</span>
                      {l.reporte && <span className="mt-0.5 inline-block"><Badge tone="warn">Reporté</Badge></span>}
                    </span>
                    <MoreHorizontal aria-hidden size={20} className="shrink-0 text-subtle" />
                  </button>
                  <Button variant="primary" icon={Check} className="!min-h-14 !min-w-28 shrink-0" aria-label={`Acheté : ${l.nom}`} onClick={() => act({ id: newId(), at: at(), t: "achete", ligne: l.id })}>Acheté</Button>
                </li>
              ))}
            </ul>
          </Card>
        ))}

        {signales.length > 0 && (
          <Card as="section" aria-label="Signalés" pad={false}>
            <h2 className="px-4 pt-4 text-small font-semibold uppercase tracking-wide text-muted">Signalés</h2>
            <ul className="divide-y divide-hairline">
              {signales.map((l) => (
                <li key={l.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 px-1">
                    <span className="block break-words text-body font-medium text-fg">{l.nom}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-2 text-small text-muted tnum">
                      <Badge tone={l.statut === "partiel" ? "warn" : "danger"}>{STATUT_LABEL[l.statut]}</Badge>
                      {l.statut === "partiel" ? `${fmtQte(l.qteAchetee ?? 0)} sur ${fmtQte(l.qte)} ${l.unite}` : `${fmtQte(l.qte)} ${l.unite}`}
                      {l.statut === "trop_cher" && l.prixConstate != null ? ` · vu à ${fmtQte(l.prixConstate)} €` : ""}
                    </span>
                  </span>
                  <Button variant="secondary" icon={Undo2} aria-label={`Annuler : ${l.nom}`} onClick={() => annuler(l)}>Annuler</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {achetes.length > 0 && (
          <Card as="section" aria-label="Achetés" pad={false}>
            <h2 className="px-4 pt-4 text-small font-semibold uppercase tracking-wide text-muted">Achetés</h2>
            <ul className="divide-y divide-hairline">
              {achetes.map((l) => (
                <li key={l.id} className="flex items-center gap-2 px-3 py-1">
                  <span className="min-w-0 flex-1 px-1 py-2">
                    <span className="block break-words text-body text-muted line-through">{l.nom}</span>
                    {l.remplacePar && <span className="block break-words text-small text-subtle">Pris : {l.remplacePar}</span>}
                  </span>
                  <Button variant={prixNotes.includes(l.id) ? "ghost" : "secondary"} icon={Euro} aria-label={`Prix payé : ${l.nom}`} onClick={() => setPrixDe(l)}>{prixNotes.includes(l.id) ? "Prix noté" : "Prix"}</Button>
                  <Button variant="ghost" icon={Undo2} aria-label={`Annuler : ${l.nom}`} onClick={() => annuler(l)}>Annuler</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {mag && terminer?.(mag, lignes, enAttente, sync)}
      {choix && <ChoixSheet ligne={choix} onAct={act} onClose={() => setChoix(null)} />}
      {prixDe && <PrixSheet ligne={prixDe} onAct={(a) => { act(a); setPrixNotes((n) => [...n, prixDe.id]); }} onClose={() => setPrixDe(null)} />}
    </>
  );
}
