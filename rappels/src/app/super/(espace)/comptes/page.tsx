"use client";

import { KeyRound, Mail, Search, SlidersHorizontal, UserCheck, UserMinus, UserPlus, UserX } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { ago, SessionEnded, useLoad } from "@/components/super/bits";
import { Alert, Badge, Button, Card, Chip, EmptyState, IconButton, PageHeader, Select, inputClass } from "@/components/ui";
import { fetchComptes, sendResetLink, setCompteMembre, setCompteRole, setCompteSuspendu, type Compte } from "@/lib/super-data";
import { showToast } from "@/lib/toast";

type Filter = "tous" | "responsables" | "employes" | "sans" | "suspendus";
const ROLE_LABEL = { responsable: "Responsable", caissier: "Employé" } as const;

/** Les restos d'une personne, en puces : « Le B · responsable ». Un resto où elle est retirée est grisé. */
function Restos({ c }: { c: Compte }) {
  if (c.restos.length === 0) return <span className="text-small text-subtle">Aucun resto</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {c.restos.map((r) => (
        <Badge key={r.id} tone={!r.actif || !r.restoActif ? "neutral" : r.role === "responsable" ? "accent" : "neutral"}>
          <span className={!r.actif ? "line-through" : ""}>{r.nom}</span> · {ROLE_LABEL[r.role].toLowerCase()}
          {!r.actif ? " (retiré)" : !r.restoActif ? " (éteint)" : ""}
        </Badge>
      ))}
    </span>
  );
}

/** Tout ce que le super admin peut faire sur un compte : rôle et appartenance par resto, lien de réinitialisation, suspension. */
function ManageSheet({ compte, onChanged, onClose }: { compte: Compte; onChanged: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmSuspend, setConfirmSuspend] = useState(false);

  async function run(key: string, fn: () => Promise<void>, ok: string) {
    if (busy) return;
    setBusy(key);
    setError("");
    try {
      await fn();
      showToast(ok, compte.prenom);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(null);
  }

  return (
    <Sheet label={`Gérer ${compte.prenom}`} onClose={onClose} closeRef={closeRef}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-title font-semibold text-fg">{compte.prenom}</h2>
          <p className="break-all text-small text-muted">{compte.email}</p>
          <p className="mt-1 text-small text-subtle">Dernière connexion : {ago(compte.derniereConnexion)}</p>
        </div>
        {compte.suspendu && <Badge tone="warn">Suspendu</Badge>}
      </div>
      {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}

      <h3 className="mb-2 mt-5 text-body font-medium text-fg">Restos et rôles</h3>
      {compte.restos.length === 0 ? (
        <p className="text-small text-muted">Cette personne n&apos;est rattachée à aucun resto.</p>
      ) : (
        <ul className="space-y-3">
          {compte.restos.map((r) => (
            <li key={r.id} className="rounded-card border border-hairline bg-surface-2 p-3">
              <p className="break-words text-body font-medium text-fg">{r.nom}{!r.restoActif && <span className="ml-2 text-small text-subtle">(éteint)</span>}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Select
                  aria-label={`Rôle de ${compte.prenom} chez ${r.nom}`}
                  value={r.role}
                  disabled={busy !== null || !r.actif}
                  onChange={(e) => void run(`role:${r.id}`, () => setCompteRole(compte.id, r.id, e.target.value as "caissier" | "responsable"), "Rôle changé")}
                  className="!w-auto min-w-40 flex-1"
                >
                  <option value="caissier">Employé</option>
                  <option value="responsable">Responsable</option>
                </Select>
                <Button
                  icon={r.actif ? UserMinus : UserPlus}
                  disabled={busy !== null}
                  onClick={() => void run(`membre:${r.id}`, () => setCompteMembre(compte.id, r.id, !r.actif), r.actif ? "Retiré du resto" : "Réintégré")}
                >
                  {r.actif ? "Retirer" : "Réintégrer"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mb-2 mt-5 text-body font-medium text-fg">Compte</h3>
      <div className="space-y-2">
        <Button full icon={Mail} disabled={busy !== null} onClick={() => void run("lien", () => sendResetLink(compte), "Lien envoyé")}>Envoyer un lien de réinitialisation</Button>
        <p className="text-small text-subtle">La personne reçoit un mail pour choisir un nouveau mot de passe. Tu ne vois jamais ce mot de passe.</p>
        {confirmSuspend || compte.suspendu ? (
          <div className="rounded-card border border-hairline p-3">
            {!compte.suspendu && <p className="mb-3 text-small text-muted">Elle ne pourra plus se connecter et ne recevra plus de rappels. Rien n&apos;est effacé : tu peux la réactiver à tout moment.</p>}
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => (compte.suspendu ? closeRef.current?.() : setConfirmSuspend(false))}>{compte.suspendu ? "Fermer" : "Annuler"}</Button>
              <Button
                variant={compte.suspendu ? "primary" : "danger"}
                icon={compte.suspendu ? UserCheck : UserX}
                disabled={busy !== null}
                onClick={() => void run("suspendre", async () => { await setCompteSuspendu(compte.id, !compte.suspendu); setConfirmSuspend(false); }, compte.suspendu ? "Compte réactivé" : "Compte suspendu")}
              >
                {compte.suspendu ? "Réactiver" : "Suspendre"}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="danger" full icon={UserX} disabled={busy !== null} onClick={() => setConfirmSuspend(true)}>Suspendre le compte</Button>
        )}
      </div>
      <Button full onClick={() => closeRef.current?.()} className="mt-5">Fermer</Button>
    </Sheet>
  );
}

/** Tous les comptes de la plateforme : recherche, filtres, gestion des rôles et de l'accès. */
export default function ComptesPage() {
  const { data, error, reload } = useLoad(fetchComptes);
  const [filter, setFilter] = useState<Filter>("tous");
  const [resto, setResto] = useState("");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const restos = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of data ?? []) for (const r of c.restos) m.set(r.id, r.nom);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  if (!data) return error ? <SessionEnded message={error} /> : <Skeleton />;
  const has = (c: Compte, role: "responsable" | "caissier") => c.restos.some((r) => r.actif && r.role === role);
  const counts: Record<Filter, number> = {
    tous: data.length,
    responsables: data.filter((c) => has(c, "responsable")).length,
    employes: data.filter((c) => has(c, "caissier")).length,
    sans: data.filter((c) => !c.restos.some((r) => r.actif)).length,
    suspendus: data.filter((c) => c.suspendu).length,
  };
  const q = query.trim().toLowerCase();
  const shown = data.filter((c) => {
    if (filter === "responsables" && !has(c, "responsable")) return false;
    if (filter === "employes" && !has(c, "caissier")) return false;
    if (filter === "sans" && c.restos.some((r) => r.actif)) return false;
    if (filter === "suspendus" && !c.suspendu) return false;
    if (resto && !c.restos.some((r) => r.id === resto)) return false;
    return !q || c.prenom.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
  });
  const open = data.find((c) => c.id === openId) ?? null;

  return (
    <>
      <PageHeader title="Comptes" subtitle="Toutes les personnes de la plateforme. Tu ne vois jamais un mot de passe." />
      <div className="mb-4 space-y-3">
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="relative md:flex-1">
            <Search aria-hidden size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher par prénom ou email" aria-label="Rechercher un compte" className={`${inputClass} pl-9`} />
          </div>
          <div className="relative md:w-64">
            <SlidersHorizontal aria-hidden size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
            <Select aria-label="Filtrer par resto" value={resto} onChange={(e) => setResto(e.target.value)} className="pl-9">
              <option value="">Tous les restos</option>
              {restos.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}
            </Select>
          </div>
        </div>
        <div role="group" aria-label="Filtrer les comptes" className="flex flex-wrap gap-2">
          {([["tous", "Tous"], ["responsables", "Responsables"], ["employes", "Employés"], ["sans", "Sans resto"], ["suspendus", "Suspendus"]] as [Filter, string][]).map(([f, label]) => (
            <Chip key={f} on={filter === f} onClick={() => setFilter(f)}>{label} <span className="tnum text-subtle">{counts[f]}</span></Chip>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={Search} title="Aucun compte ne correspond" text="Change la recherche ou les filtres." />
      ) : (
        <>
          <Card pad={false} className="hidden overflow-hidden md:block">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-hairline bg-surface-2 text-caption uppercase tracking-wider text-subtle">
                  <th scope="col" className="px-4 py-2.5 font-medium">Personne</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Restos et rôles</th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium lg:table-cell">Dernière connexion</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Statut</th>
                  <th scope="col" className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {shown.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-2.5">
                      <p className="break-words text-body font-medium text-fg">{c.prenom}</p>
                      <p className="break-all text-small text-muted">{c.email}</p>
                    </td>
                    <td className="px-3 py-2.5"><Restos c={c} /></td>
                    <td className="hidden px-3 py-2.5 text-small text-muted lg:table-cell">{ago(c.derniereConnexion)}</td>
                    <td className="px-3 py-2.5">{c.suspendu ? <Badge tone="warn">Suspendu</Badge> : <Badge tone="ok">Actif</Badge>}</td>
                    <td className="px-2 py-1 text-right"><IconButton icon={KeyRound} label={`Gérer ${c.prenom}`} onClick={() => setOpenId(c.id)} className="ml-auto" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <ul className="space-y-3 md:hidden">
            {shown.map((c) => (
              <li key={c.id}>
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-body font-medium text-fg">{c.prenom}</p>
                      <p className="break-all text-small text-muted">{c.email}</p>
                    </div>
                    {c.suspendu ? <Badge tone="warn">Suspendu</Badge> : <Badge tone="ok">Actif</Badge>}
                  </div>
                  <div className="mt-2"><Restos c={c} /></div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-small text-subtle">Connexion : {ago(c.derniereConnexion)}</span>
                    <Button icon={KeyRound} onClick={() => setOpenId(c.id)}>Gérer</Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 text-small text-subtle">{shown.length} compte{shown.length > 1 ? "s" : ""} sur {data.length}.</p>
      {open && <ManageSheet key={open.id} compte={open} onChanged={reload} onClose={() => setOpenId(null)} />}
    </>
  );
}
