"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, ChevronDown, ChevronUp, Pencil, Plus, Store } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { ErrorLine, Lab } from "@/components/stock/bits";
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, Select } from "@/components/ui";
import { MAGASIN_NOM_MAX, MAX_MAGASINS, cleanMagasinNom, deplacer, validateMagasinNom, type Magasin } from "@/lib/courses";
import { creerMagasin, listMagasins, modifierMagasin, ordonnerMagasins } from "@/lib/courses-data";
import { listFournisseurs } from "@/lib/stock-data";
import type { Fournisseur } from "@/lib/stock";
import { showToast } from "@/lib/toast";

/** Charge les magasins de mon resto (actifs et archivés) ; `reload` les relit après une action. */
export function useMagasins() {
  const [list, setList] = useState<Magasin[] | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    void listMagasins().then((l) => { setList(l); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger les magasins."));
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { list, error, reload };
}

/** Un magasin = une liste de courses. (Les listes arrivent à l'étape suivante.) */
export function MagasinCards() {
  const { list, error } = useMagasins();
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!list) return <Skeleton />;
  const actifs = list.filter((m) => !m.archive);
  if (actifs.length === 0) return <EmptyState icon={Store} title="Aucun magasin" text="Ajoute tes magasins pour préparer tes listes de courses." />;
  return (
    <ul aria-label="Magasins" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {actifs.map((m) => (
        <li key={m.id}>
          <Card className="flex min-h-16 items-center gap-3">
            <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted"><Store size={20} strokeWidth={1.5} /></span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-body font-medium text-fg">{m.nom}</span>
              <span className="block text-small text-muted">Liste bientôt disponible</span>
            </span>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** Feuille « Modifier le magasin » : nom, fournisseur lié (si le stock est allumé) et archivage. */
function EditSheet({ magasin, autres, fournisseurs, onDone, onClose }: { magasin: Magasin; autres: Magasin[]; fournisseurs: Fournisseur[]; onDone: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [nom, setNom] = useState(magasin.nom);
  const [four, setFour] = useState(magasin.fournisseurId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const problem = validateMagasinNom(nom, autres.filter((m) => !m.archive && m.id !== magasin.id));

  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setError("");
    try {
      await modifierMagasin(magasin.id, cleanMagasinNom(nom), four || null, magasin.archive);
      showToast("Magasin enregistré", "");
      closeRef.current?.();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Sheet label="Modifier le magasin" onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">Modifier le magasin</h2>
      <div className="mt-4 space-y-4">
        <Field label="Nom" error={nom && problem ? problem : undefined}>
          {(id, d) => <Input id={id} aria-describedby={d} value={nom} maxLength={MAGASIN_NOM_MAX} onChange={(e) => setNom(e.target.value)} />}
        </Field>
        {fournisseurs.length > 0 && (
          <div>
            <Lab htmlFor="mag-four">Fournisseur du stock lié</Lab>
            <Select id="mag-four" value={four} onChange={(e) => setFour(e.target.value)}>
              <option value="">Aucun</option>
              {fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
            </Select>
            <p className="mt-1 text-small text-subtle">Les produits en alerte de ce fournisseur seront proposés dans la liste de ce magasin.</p>
          </div>
        )}
      </div>
      <ErrorLine text={error} />
      <SheetFooter>
        <Button variant="primary" full disabled={!!problem || busy} onClick={() => void save()}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
        <Button variant="ghost" full onClick={() => closeRef.current?.()}>Annuler</Button>
      </SheetFooter>
    </Sheet>
  );
}

/** Gestion des magasins (responsable) : ajouter, renommer, ordre, fournisseur lié, archiver / restaurer. */
export function MagasinsAdmin() {
  const { list, error: loadError, reload } = useMagasins();
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [nom, setNom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Magasin | null>(null);
  const [askArchive, setAskArchive] = useState<Magasin | null>(null);

  // Le stock est une option : sans lui (ou sans droit), on ne propose simplement pas de lier un fournisseur.
  useEffect(() => { void listFournisseurs().then(setFournisseurs, () => setFournisseurs([])); }, []);

  if (loadError) return <Alert tone="danger">{loadError}</Alert>;
  if (!list) return <Skeleton />;
  const actifs = list.filter((m) => !m.archive);
  const archives = list.filter((m) => m.archive);
  const problem = nom ? validateMagasinNom(nom, actifs) : null;
  const fournisseurNom = (id: string | null) => fournisseurs.find((f) => f.id === id)?.nom;

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      showToast(ok, "");
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  const add = () => {
    if (!cleanMagasinNom(nom) || problem || busy) return;
    void act(() => creerMagasin(cleanMagasinNom(nom), null), "Magasin ajouté").then(() => setNom(""));
  };
  const move = (i: number, d: -1 | 1) => {
    const next = deplacer(actifs, i, d);
    if (next !== actifs) void act(() => ordonnerMagasins(next.map((m) => m.id)), "Ordre enregistré");
  };

  return (
    <div className="space-y-4">
      <Card as="section" aria-label="Ajouter un magasin">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Nouveau magasin" error={problem ?? undefined}>
              {(id, d) => <Input id={id} aria-describedby={d} placeholder="Ex. Grand Frais" value={nom} maxLength={MAGASIN_NOM_MAX} onChange={(e) => setNom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />}
            </Field>
          </div>
          <Button variant="primary" icon={Plus} disabled={!cleanMagasinNom(nom) || !!problem || busy || actifs.length >= MAX_MAGASINS} onClick={add}>Ajouter</Button>
        </div>
        {actifs.length >= MAX_MAGASINS && <p className="mt-2 text-small text-subtle">{MAX_MAGASINS} magasins au plus : archive-en un pour en ajouter.</p>}
      </Card>
      <ErrorLine text={error} />

      <Card as="section" aria-label="Magasins" pad={false}>
        {actifs.length === 0 ? (
          <p className="p-4 text-body text-muted md:p-5">Aucun magasin pour l&apos;instant.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {actifs.map((m, i) => (
              <li key={m.id} className="flex items-center gap-1 px-4 py-2 md:px-5">
                <span className="min-w-0 flex-1 py-1">
                  <span className="block break-words text-body font-medium text-fg">{m.nom}</span>
                  {fournisseurNom(m.fournisseurId) && <Badge tone="neutral">{fournisseurNom(m.fournisseurId)}</Badge>}
                </span>
                <IconButton icon={ChevronUp} label={`Monter ${m.nom}`} disabled={i === 0 || busy} onClick={() => move(i, -1)} />
                <IconButton icon={ChevronDown} label={`Descendre ${m.nom}`} disabled={i === actifs.length - 1 || busy} onClick={() => move(i, 1)} />
                <IconButton icon={Pencil} label={`Modifier ${m.nom}`} onClick={() => setEdit(m)} />
                <IconButton icon={Archive} label={`Archiver ${m.nom}`} disabled={busy} onClick={() => setAskArchive(m)} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {archives.length > 0 && (
        <Card as="section" aria-label="Magasins archivés" pad={false}>
          <p className="px-4 pt-4 text-small font-medium text-muted md:px-5">Archivés</p>
          <ul className="divide-y divide-hairline">
            {archives.map((m) => (
              <li key={m.id} className="flex items-center gap-2 px-4 py-2 opacity-80 md:px-5">
                <span className="min-w-0 flex-1 break-words text-body text-muted">{m.nom}</span>
                <Button variant="secondary" icon={ArchiveRestore} disabled={busy} aria-label={`Restaurer ${m.nom}`} onClick={() => void act(() => modifierMagasin(m.id, m.nom, m.fournisseurId, false), "Magasin restauré")}>Restaurer</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {edit && <EditSheet magasin={edit} autres={list} fournisseurs={fournisseurs} onDone={reload} onClose={() => setEdit(null)} />}
      {askArchive && (
        <Confirm
          danger
          title={`Archiver ${askArchive.nom} ?`}
          text="Le magasin disparaît de tes listes de courses. Tu pourras le restaurer à tout moment."
          yes="Archiver"
          onYes={() => void act(() => modifierMagasin(askArchive.id, askArchive.nom, askArchive.fournisseurId, true), "Magasin archivé")}
          onClose={() => setAskArchive(null)}
        />
      )}
    </div>
  );
}
