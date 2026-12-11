"use client";

import { KeyRound, Pause, Play, Plus, RotateCcw, Search, Settings2, Share2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { FreshCode, installLink, NewRestoForm, shareText, type Fresh } from "@/components/admin/NewResto";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { ago, SessionEnded, useLoad } from "@/components/super/bits";
import { Alert, Badge, Button, Card, Chip, EmptyState, IconButton, IconLink, Input, PageHeader, inputClass } from "@/components/ui";
import { inviteResponsable } from "@/lib/admin-data";
import { createRestoSuper, fetchRestos, fetchRestosStats, purgeResto, restoreResto, suspendResto, trashResto, type RestoStats, type SuperResto } from "@/lib/super-data";
import { showToast } from "@/lib/toast";

type Action = { kind: "suspend" | "reactivate" | "trash" | "purge"; resto: SuperResto };
type Filter = "tous" | "actif" | "suspendu" | "corbeille";

const BADGE: Record<SuperResto["statut"], { text: string; tone: "ok" | "warn" | "neutral" }> = {
  actif: { text: "Actif", tone: "ok" },
  suspendu: { text: "Suspendu", tone: "warn" },
  corbeille: { text: "Corbeille", tone: "neutral" },
};
const n = (v: number) => v.toLocaleString("fr-FR");

/** Confirmation avant toute action sensible. La purge définitive demande de recopier le nom exact du resto. */
function ConfirmSheet({ action, onDone, onClose }: { action: Action; onDone: (msg: string) => void; onClose: () => void }) {
  const { kind, resto } = action;
  const closeRef = useRef<(() => void) | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const copy = {
    suspend: { title: `Suspendre ${resto.nom} ?`, body: `Ses ${resto.nbMembres} membre${resto.nbMembres > 1 ? "s" : ""} ne voient plus rien et ne reçoivent plus de rappels. Rien n'est effacé : tu peux réactiver à tout moment.`, ok: "Suspendre", done: "Resto suspendu" },
    reactivate: { title: `Réactiver ${resto.nom} ?`, body: "Ses membres retrouvent tout, exactement comme avant.", ok: "Réactiver", done: "Resto réactivé" },
    trash: { title: `Mettre ${resto.nom} à la corbeille ?`, body: "Plus personne n'y a accès. Rien n'est effacé : tu peux le restaurer depuis la corbeille, ou le supprimer pour de bon plus tard.", ok: "Mettre à la corbeille", done: "Resto à la corbeille" },
    purge: { title: `Supprimer ${resto.nom} définitivement ?`, body: "Tâches, missions, stock, équipe, codes : tout ce resto est effacé et ne pourra pas être récupéré. Les comptes des personnes restent. Pour confirmer, recopie le nom exact du resto.", ok: "Supprimer pour de bon", done: "Resto supprimé" },
  }[kind];

  async function run() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "suspend") await suspendResto(resto.id, true);
      else if (kind === "reactivate") await suspendResto(resto.id, false);
      else if (kind === "trash") await trashResto(resto.id);
      else await purgeResto(resto.id, typed);
      onDone(copy.done);
      closeRef.current?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }
  return (
    <Sheet label={copy.title} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">{copy.title}</h2>
      {(kind === "suspend" || kind === "trash") && resto.nbMembres > 0 && (
        <div className="mt-3"><Alert tone="warn">Toute l&apos;équipe sera bloquée ({resto.nbMembres} {resto.nbMembres > 1 ? "personnes" : "personne"}).</Alert></div>
      )}
      <p className="mt-3 text-body text-muted">{copy.body}</p>
      {kind === "purge" && (
        <div className="mt-3">
          <label htmlFor="purge-nom" className="mb-1.5 block text-small font-medium text-muted">Nom du resto</label>
          <Input id="purge-nom" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={resto.nom} />
        </div>
      )}
      {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button onClick={() => closeRef.current?.()}>Annuler</Button>
        <Button variant={kind === "trash" || kind === "purge" ? "danger" : "primary"} disabled={busy || (kind === "purge" && typed !== resto.nom)} onClick={() => void run()}>{busy ? "…" : copy.ok}</Button>
      </div>
    </Sheet>
  );
}

type RowProps = { r: SuperResto; stats: RestoStats | undefined; busy: boolean; onAction: (a: Action) => void; onCode: (r: SuperResto) => void; onRestored: (r: SuperResto) => void };

function Actions({ r, busy, onAction, onCode, onRestored }: Omit<RowProps, "stats">) {
  if (r.statut === "corbeille") {
    return (
      <div className="flex items-center justify-end">
        <IconButton icon={RotateCcw} label={`Restaurer ${r.nom}`} disabled={busy} onClick={() => onRestored(r)} />
        <IconButton icon={Trash2} label={`Supprimer ${r.nom} définitivement`} disabled={busy} onClick={() => onAction({ kind: "purge", resto: r })} className="hover:text-danger" />
      </div>
    );
  }
  return (
    <div className="flex items-center justify-end">
      <IconLink icon={Settings2} label={`Régler ${r.nom}`} href={`/super/restos/${r.id}`} />
      <IconButton icon={r.statut === "suspendu" ? Play : Pause} label={`${r.statut === "suspendu" ? "Réactiver" : "Suspendre"} ${r.nom}`} disabled={busy} onClick={() => onAction({ kind: r.statut === "suspendu" ? "reactivate" : "suspend", resto: r })} />
      <IconButton icon={KeyRound} label={`Nouveau code responsable pour ${r.nom}`} disabled={busy} onClick={() => onCode(r)} />
      <IconButton icon={Share2} label={`Partager le lien d'installation de ${r.nom}`} onClick={() => void shareText(r.nom, `Installe l'app ${r.nom} : ${installLink(r.slug)}`, installLink(r.slug))} />
      <IconButton icon={Trash2} label={`Mettre ${r.nom} à la corbeille`} disabled={busy} onClick={() => onAction({ kind: "trash", resto: r })} className="hover:text-danger" />
    </div>
  );
}

const Sigle = ({ r }: { r: SuperResto }) => (
  <span className="inline-flex h-9 min-w-11 shrink-0 items-center justify-center rounded-control px-1.5 text-caption font-semibold text-white" style={{ background: r.brand.colors.primary }}>{r.sigle}</span>
);

/** Tous les restos de la plateforme : tableau sur grand écran, cartes sur téléphone. */
export default function SuperRestosPage() {
  const { data, error, reload } = useLoad(async () => ({ list: await fetchRestos(), stats: await fetchRestosStats().catch((): Record<string, RestoStats> => ({})) }));
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [creating, setCreating] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("nouveau") === "1");
  const [filter, setFilter] = useState<Filter>("tous");
  const [query, setQuery] = useState("");

  async function newCode(r: SuperResto) {
    setBusy(true);
    setFailure("");
    try {
      const c = await inviteResponsable(r.id);
      setFresh({ nom: r.nom, slug: r.slug, code: c.code });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  async function restore(r: SuperResto) {
    setBusy(true);
    try {
      await restoreResto(r.id);
      showToast("Resto restauré", r.nom);
      reload();
    } catch (e) {
      showToast("Impossible", e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  if (!data) return error ? <SessionEnded message={error} /> : <Skeleton />;
  const { list, stats } = data;
  const counts: Record<Filter, number> = { tous: list.filter((r) => r.statut !== "corbeille").length, actif: list.filter((r) => r.statut === "actif").length, suspendu: list.filter((r) => r.statut === "suspendu").length, corbeille: list.filter((r) => r.statut === "corbeille").length };
  const q = query.trim().toLowerCase();
  const shown = list.filter((r) => (filter === "tous" ? r.statut !== "corbeille" : r.statut === filter) && (!q || r.nom.toLowerCase().includes(q) || r.slug.includes(q)));
  const rowProps = { busy, onAction: setAction, onCode: (r: SuperResto) => void newCode(r), onRestored: (r: SuperResto) => void restore(r) };

  return (
    <>
      <PageHeader title="Restos" subtitle="Créer, régler, suspendre ou supprimer un resto. Rien n'est effacé sans passer par la corbeille." actions={<Button variant="primary" icon={Plus} aria-expanded={creating} onClick={() => setCreating((v) => !v)}>Nouveau resto</Button>} />
      {fresh && <div className="mb-4"><FreshCode fresh={fresh} onClose={() => setFresh(null)} /></div>}
      {failure && <div className="mb-4"><Alert tone="danger">{failure}</Alert></div>}
      {creating && (
        <div className="mb-6 max-w-[720px]">
          <NewRestoForm takenSlugs={list.map((r) => r.slug)} create={createRestoSuper} onCreated={(f) => { setFresh(f); setCreating(false); reload(); }} />
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div role="group" aria-label="Filtrer les restos" className="flex flex-wrap gap-2">
          {([["tous", "Tous"], ["actif", "Actifs"], ["suspendu", "Suspendus"], ["corbeille", "Corbeille"]] as [Filter, string][]).map(([f, label]) => (
            <Chip key={f} on={filter === f} onClick={() => setFilter(f)}>{label} <span className="tnum text-subtle">{counts[f]}</span></Chip>
          ))}
        </div>
        <div className="relative md:w-72">
          <Search aria-hidden size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un resto" aria-label="Rechercher un resto" className={`${inputClass} pl-9`} />
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={Search} title={q ? "Aucun resto ne correspond" : filter === "corbeille" ? "La corbeille est vide" : "Aucun resto"} text={q ? "Essaie un autre nom." : undefined} />
      ) : (
        <>
          <Card pad={false} className="hidden overflow-hidden md:block">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-hairline bg-surface-2 text-caption uppercase tracking-wider text-subtle">
                  <th scope="col" className="px-4 py-2.5 font-medium">Resto</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Statut</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Membres</th>
                  <th scope="col" className="hidden px-3 py-2.5 text-right font-medium lg:table-cell">Connectés 7 j</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Cases 7 j</th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium lg:table-cell">Dernière activité</th>
                  <th scope="col" className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {shown.map((r) => {
                  const s = stats[r.id];
                  const b = BADGE[r.statut];
                  return (
                    <tr key={r.id} data-statut={r.statut} className="hover:bg-surface-2/60">
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-3">
                          <Sigle r={r} />
                          <div className="min-w-0">
                            <p className="break-words text-body font-medium text-fg">{r.nom}</p>
                            <p className="text-small text-muted">/r/{r.slug}{r.statut === "corbeille" && r.joursCorbeille !== null ? ` · à la corbeille depuis ${r.joursCorbeille} j` : ""}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2"><Badge tone={b.tone}>{b.text}</Badge></td>
                      <td className="tnum px-3 py-2 text-right text-body text-fg">{n(r.nbMembres)}</td>
                      <td className="tnum hidden px-3 py-2 text-right text-body text-fg lg:table-cell">{s ? n(s.actifs7j) : "—"}</td>
                      <td className="tnum px-3 py-2 text-right text-body text-fg">{s ? n(s.coches7j) : "—"}</td>
                      <td className="hidden px-3 py-2 text-small text-muted lg:table-cell">{s ? ago(s.derniereActivite) : "—"}</td>
                      <td className="px-2 py-1"><Actions r={r} {...rowProps} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <ul className="space-y-3 md:hidden">
            {shown.map((r) => {
              const s = stats[r.id];
              const b = BADGE[r.statut];
              return (
                <li key={r.id} data-statut={r.statut}>
                  <Card>
                    <div className="flex items-start gap-3">
                      <Sigle r={r} />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-body font-medium text-fg">{r.nom}</p>
                        <p className="text-small text-muted">/r/{r.slug}</p>
                      </div>
                      <Badge tone={b.tone}>{b.text}</Badge>
                    </div>
                    <p className="mt-2 text-small text-muted">
                      {r.nbMembres} membre{r.nbMembres > 1 ? "s" : ""}{s ? ` · ${n(s.coches7j)} case${s.coches7j > 1 ? "s" : ""} cochée${s.coches7j > 1 ? "s" : ""} en 7 j · activité ${ago(s.derniereActivite)}` : ""}
                      {r.statut === "corbeille" && r.joursCorbeille !== null ? ` · à la corbeille depuis ${r.joursCorbeille} j` : ""}
                    </p>
                    <div className="-mx-2 mt-1"><Actions r={r} {...rowProps} /></div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {action && (
        <ConfirmSheet
          action={action}
          onClose={() => setAction(null)}
          onDone={(msg) => {
            showToast(msg, action.resto.nom);
            reload();
          }}
        />
      )}
    </>
  );
}
