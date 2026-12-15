"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, ClipboardCheck, Copy, PackageCheck, Send } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { ErrorLine, Lab } from "@/components/stock/bits";
import { Alert, BackLink, Badge, Button, Card, CardHeader, EmptyState, PageHeader, Select, Stat } from "@/components/ui";
import { PhotoField } from "@/components/courses/PhotoField";
import { useMagasins } from "@/components/courses/Magasins";
import { MOTIF_LABEL, buildRapport, fmtEuro, fmtQte, type Ligne, type Magasin, type RapportManquant, type Sortie, type SortiePrive } from "@/lib/courses";
import { decider, definirTicket, getSortie, listLignes, listPrives, listSorties, stockAppliquer, stockPropositions, type StockProposition } from "@/lib/courses-data";
import { useAppState } from "@/lib/store";
import { copyText, openLink } from "@/lib/open-link";
import { serviceConfig } from "@/lib/service";
import { whatsappLink } from "@/lib/stock";
import { showToast } from "@/lib/toast";

const quand = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(",", " à").replace(":", "h");

/** Les comptes rendus de courses : le plus récent d'abord, avec ce qui reste à traiter. */
export function ListeComptesRendus() {
  const [list, setList] = useState<Sortie[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void listSorties().then((l) => setList(l), (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger les comptes rendus."));
  }, []);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!list) return <Skeleton />;
  if (list.length === 0) return <EmptyState icon={ClipboardCheck} title="Aucun compte rendu" text="Quand quelqu'un termine ses courses, le compte rendu apparaît ici." />;
  return (
    <ul aria-label="Comptes rendus" className="grid gap-3 md:grid-cols-2">
      {list.map((s) => (
        <li key={s.id}>
          <Link href={`/courses/comptes-rendus/${s.id}`} className="block rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink">
            <Card className="flex min-h-16 items-center gap-3 transition-colors hover:bg-surface-2">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-body font-medium text-fg">{s.magasinNom}</span>
                <span className="block text-small text-muted">{quand(s.termineeLe)}{s.parPrenom ? ` · ${s.parPrenom}` : ""}</span>
                <span className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="neutral">{s.achetes.length} {s.achetes.length > 1 ? "achetés" : "acheté"}</Badge>
                  {s.manquants.length > 0 && <Badge tone={s.aTraiter > 0 ? "warn" : "ok"}>{s.aTraiter > 0 ? `${s.aTraiter} à traiter` : "Traité"}</Badge>}
                </span>
              </span>
              <ChevronRight aria-hidden size={18} className="shrink-0 text-subtle" />
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Feuille « Racheter ailleurs » : choisir le magasin où le produit est déplacé. */
function AilleursSheet({ nom, autres, onPick, onClose }: { nom: string; autres: Magasin[]; onPick: (id: string) => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [vers, setVers] = useState("");
  return (
    <Sheet label="Racheter ailleurs" onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">Racheter ailleurs</h2>
      <p className="mt-1 break-words text-body text-muted">{nom} ira dans la liste du magasin choisi.</p>
      <Lab htmlFor="ail-mag">Magasin</Lab>
      <Select id="ail-mag" value={vers} onChange={(e) => setVers(e.target.value)}>
        <option value="">Choisir un magasin</option>
        {autres.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
      </Select>
      <SheetFooter>
        <Button variant="primary" full disabled={!vers} onClick={() => { closeRef.current?.(); onPick(vers); }}>Déplacer</Button>
        <Button variant="ghost" full onClick={() => closeRef.current?.()}>Annuler</Button>
      </SheetFooter>
    </Sheet>
  );
}

function motifTexte(m: RapportManquant) {
  if (m.motif === "partiel") return `${fmtQte(m.achetee ?? 0)} sur ${fmtQte(m.qte)} ${m.unite}`;
  return `${fmtQte(m.reste)} ${m.unite}${m.motif === "trop_cher" && m.prix != null ? ` · vu à ${fmtQte(m.prix)} €` : ""}`;
}

/** Suivi du responsable : total payé, ticket de caisse, mise à jour du stock. L'employé qui a fait les courses peut seulement joindre le ticket. */
function Suivi({ sortie, responsable, onChanged }: { sortie: Sortie; responsable: boolean; onChanged: () => void }) {
  const moi = useAppState()?.profile.id ?? null;
  const [prive, setPrive] = useState<SortiePrive | null>(null);
  const [stock, setStock] = useState<StockProposition | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sid = sortie.id;
  const load = useCallback(() => {
    if (!responsable) return;
    void listPrives().then((m) => setPrive(m[sid] ?? null), () => setPrive(null));
    void stockPropositions(sid).then(setStock, () => setStock(null));
  }, [responsable, sid]);
  useEffect(() => { load(); }, [load]);

  const auteur = sortie.parId !== null && sortie.parId === moi;
  if (!responsable && !auteur) return null;

  async function stockRun(appliquer: boolean) {
    setBusy(true);
    setError("");
    try {
      const n = await stockAppliquer(sid, appliquer);
      showToast(appliquer ? (n > 0 ? "Stock mis à jour" : "Rien à ajouter au stock") : "Stock laissé tel quel", "");
      load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  const proposables = (stock?.items ?? []).filter((i) => i.meme_unite);
  return (
    <div className="mb-4 grid gap-4 lg:grid-cols-2">
      <Card as="section" aria-label="Ticket et prix">
        <CardHeader title={responsable ? "Prix et ticket" : "Ticket de caisse"} />
        {responsable && (
          <div className="mb-3 grid gap-3">
            <Stat label="Total payé" value={prive?.total != null ? fmtEuro(prive.total) : "Non saisi"} />
          </div>
        )}
        <PhotoField
          path={responsable ? (prive?.ticketPath ?? null) : null}
          dossier="tickets"
          voir={responsable}
          labelAjouter="Photographier le ticket"
          labelChanger="Changer le ticket"
          onSaved={async (p) => { await definirTicket(sid, p); load(); }}
        />
      </Card>
      {responsable && stock?.stock && (
        <Card as="section" aria-label="Mise à jour du stock">
          <CardHeader title="Mise à jour du stock" />
          {stock.decision ? (
            <p><Badge tone={stock.decision === "applique" ? "ok" : "neutral"}>{stock.decision === "applique" ? "Stock mis à jour" : "Stock laissé tel quel"}</Badge></p>
          ) : proposables.length === 0 ? (
            <p className="text-body text-muted">Aucun produit acheté ne correspond au stock (même nom, même unité).</p>
          ) : (
            <>
              <ul className="mb-3 space-y-1 text-body text-fg">
                {proposables.map((i) => (
                  <li key={i.produit} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words">{i.produit_nom}</span>
                    <span className="shrink-0 text-muted tnum">+{fmtQte(i.ajout)} {i.unite} ({fmtQte(i.stock)} → {fmtQte(i.stock + i.ajout)})</span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon={PackageCheck} disabled={busy} onClick={() => void stockRun(true)}>Ajouter au stock</Button>
                <Button variant="ghost" disabled={busy} onClick={() => void stockRun(false)}>Laisser le stock</Button>
              </div>
            </>
          )}
          <ErrorLine text={error} />
        </Card>
      )}
    </div>
  );
}

/** Un compte rendu : acheté, manquant (avec les décisions du responsable) et partage du résumé. */
export function CompteRendu({ id, responsable }: { id: string; responsable: boolean }) {
  const { list: magasins } = useMagasins();
  const [sortie, setSortie] = useState<Sortie | null | undefined>(undefined);
  const [actives, setActives] = useState<Ligne[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ailleurs, setAilleurs] = useState<RapportManquant | null>(null);
  const [suppr, setSuppr] = useState<RapportManquant | null>(null);

  const reload = useCallback(() => {
    void Promise.all([getSortie(id), listLignes().catch(() => [] as Ligne[])]).then(
      ([s, l]) => { setSortie(s); setActives(l); setError(""); },
      (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger le compte rendu."),
    );
  }, [id]);
  useEffect(() => { reload(); }, [reload]);

  const back = <div className="mb-2"><BackLink href="/courses/comptes-rendus" label="Retour aux comptes rendus" /></div>;
  if (error) return <>{back}<Alert tone="danger">{error}</Alert></>;
  if (sortie === undefined) return <>{back}<Skeleton /></>;
  if (sortie === null) return <>{back}<EmptyState icon={ClipboardCheck} title="Compte rendu introuvable" text="Il n'existe plus ou n'est pas dans ton resto." /></>;

  const texte = buildRapport(sortie, quand(sortie.termineeLe));
  const peutDecider = (m: RapportManquant) => responsable && !sortie.decisions[m.ligne] && actives.some((l) => l.id === m.ligne && l.reporte);
  const autres = (magasins ?? []).filter((m) => !m.archive && m.id !== sortie.magasinId);
  const nomMagasin = (mid: string | null) => magasins?.find((m) => m.id === mid)?.nom ?? null;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError("");
    try { await fn(); showToast(ok, ""); reload(); } catch (e) { setError(e instanceof Error ? e.message : "Réessaie."); }
    setBusy(false);
  }
  const partager = async () => {
    try {
      if (navigator.share) await navigator.share({ title: `Courses ${sortie.magasinNom}`, text: texte });
      else openLink(whatsappLink(null, texte));
    } catch { /* partage annulé */ }
  };
  const decisionLabel = (m: RapportManquant) => {
    const d = sortie.decisions[m.ligne];
    if (!d) return null;
    if (d.d === "racheter") return `Racheté ailleurs${d.vers ? ` : ${d.vers}` : ""}`;
    return d.d === "reporter" ? "Reporté" : "Supprimé";
  };

  return (
    <>
      {back}
      <PageHeader
        title={`Courses ${sortie.magasinNom}`}
        subtitle={`${quand(sortie.termineeLe)}${sortie.parPrenom ? ` · ${sortie.parPrenom}` : ""}`}
        actions={
          <>
            <Button variant="primary" icon={Send} onClick={() => void partager()}>Partager le résumé</Button>
            <Button icon={Copy} onClick={() => void copyText(texte).then((ok) => showToast(ok ? "Résumé copié" : "Copie impossible", ""))}>Copier</Button>
          </>
        }
      />
      <ErrorLine text={error} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:max-w-md">
        <Stat label="Achetés" value={sortie.achetes.length} />
        <Stat label="Manquants" value={sortie.manquants.length} />
      </div>

      <Suivi sortie={sortie} responsable={responsable} onChanged={reload} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card as="section" aria-label="Manquants" pad={false}>
          <div className="px-4 pt-4 md:px-5"><CardHeader title="Manquants" /></div>
          {sortie.manquants.length === 0 ? (
            <p className="px-4 pb-4 text-body text-muted md:px-5">Rien ne manque.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {sortie.manquants.map((m) => {
                const dec = decisionLabel(m);
                return (
                  <li key={m.ligne} className="px-4 py-3 md:px-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 break-words text-body font-medium text-fg">{m.nom}</span>
                      <Badge tone={m.motif === "partiel" || m.motif === "non_fait" ? "warn" : "danger"}>{MOTIF_LABEL[m.motif]}</Badge>
                    </div>
                    <p className="text-small text-muted tnum">{motifTexte(m)}</p>
                    {dec && <p className="mt-1"><Badge tone="ok">{dec}</Badge></p>}
                    {peutDecider(m) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button disabled={busy || autres.length === 0} onClick={() => setAilleurs(m)} aria-label={`Racheter ailleurs : ${m.nom}`}>Racheter ailleurs</Button>
                        <Button disabled={busy} onClick={() => void run(() => decider(m.ligne, "reporter"), "Reporté")} aria-label={`Reporter : ${m.nom}`}>Reporter</Button>
                        <Button variant="danger" disabled={busy} onClick={() => setSuppr(m)} aria-label={`Supprimer : ${m.nom}`}>Supprimer</Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card as="section" aria-label="Achetés" pad={false}>
          <div className="px-4 pt-4 md:px-5"><CardHeader title="Achetés" /></div>
          {sortie.achetes.length === 0 ? (
            <p className="px-4 pb-4 text-body text-muted md:px-5">Rien n&apos;a été acheté.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {sortie.achetes.map((a, i) => (
                <li key={`${a.nom}-${i}`} className="flex items-start justify-between gap-3 px-4 py-2 md:px-5">
                  <span className="min-w-0">
                    <span className="block break-words text-body text-fg">{a.nom}</span>
                    {a.remplace_par && <span className="block break-words text-small text-muted">Remplacé par {a.remplace_par}</span>}
                  </span>
                  <span className="shrink-0 text-body text-muted tnum">{fmtQte(a.achetee)} {a.unite}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {ailleurs && (
        <AilleursSheet nom={ailleurs.nom} autres={autres} onClose={() => setAilleurs(null)}
          onPick={(mid) => void run(() => decider(ailleurs.ligne, "racheter", mid), `Déplacé vers ${nomMagasin(mid) ?? "l'autre magasin"}`)} />
      )}
      {suppr && (
        <Confirm danger title={`Supprimer ${suppr.nom} ?`} text="Le produit est retiré de la liste, il ne sera pas racheté." yes="Supprimer"
          onYes={() => void run(() => decider(suppr.ligne, "supprimer"), "Supprimé")} onClose={() => setSuppr(null)} />
      )}
    </>
  );
}
