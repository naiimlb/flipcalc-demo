"use client";

import { Activity, Building2, CheckCheck, Plus, UserX, Users, Wifi } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/components/Skeleton";
import { ago, fmtDateTime, fmtTime, SessionEnded, useLoad } from "@/components/super/bits";
import { Alert, Badge, ButtonLink, Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import { fetchJournal, fetchMoi, fetchRestos, fetchRestosStats, fetchStats, journalText, type RestoStats } from "@/lib/super-data";

const n = (v: number) => v.toLocaleString("fr-FR");

/** Tableau de bord du super admin : l'état de la plateforme en un coup d'œil, les restos les plus actifs, les dernières actions. */
export default function SuperPage() {
  const { data, error } = useLoad(async () => {
    const [moi, restos, stats, restosStats, journal] = await Promise.all([fetchMoi(), fetchRestos(), fetchStats().catch(() => null), fetchRestosStats().catch((): Record<string, RestoStats> => ({})), fetchJournal(8)]);
    return { moi, restos, stats, restosStats, journal };
  });
  if (error && !data) return <SessionEnded message={error} />;
  if (!data) return <Skeleton />;
  const { moi, restos, stats, restosStats, journal } = data;
  const count = (s: "actif" | "suspendu" | "corbeille") => restos.filter((r) => r.statut === s).length;
  const live = restos.filter((r) => r.statut !== "corbeille");
  const top = [...live].sort((a, b) => (restosStats[b.id]?.coches7j ?? 0) - (restosStats[a.id]?.coches7j ?? 0) || a.nom.localeCompare(b.nom)).slice(0, 6);

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        subtitle={`Ta session se termine à ${fmtTime(moi.expireLe)} (${moi.sessionHeures} h au maximum).`}
        actions={<ButtonLink href="/super/restos?nouveau=1" variant="primary" icon={Plus}>Nouveau resto</ButtonLink>}
      />

      {(moi.essaisRates > 0 || moi.codeCourt || count("suspendu") > 0) && (
        <div className="mb-6 space-y-2">
          {moi.essaisRates > 0 && (
            <Alert tone="warn" action={<Link href="/super/securite" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink underline underline-offset-4">Voir le journal</Link>}>
              {moi.essaisRates} essai{moi.essaisRates > 1 ? "s" : ""} raté{moi.essaisRates > 1 ? "s" : ""} depuis ta dernière visite.
            </Alert>
          )}
          {moi.codeCourt && (
            <Alert tone="warn" action={<Link href="/super/securite" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink underline underline-offset-4">Le changer</Link>}>
              Ton code d&apos;accès est court : on peut le deviner.
            </Alert>
          )}
          {count("suspendu") > 0 && (
            <Alert action={<Link href="/super/restos" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink underline underline-offset-4">Voir</Link>}>
              {count("suspendu")} resto{count("suspendu") > 1 ? "s" : ""} suspendu{count("suspendu") > 1 ? "s" : ""}.
            </Alert>
          )}
        </div>
      )}

      <section aria-label="Chiffres clés" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Restos actifs" value={n(count("actif"))} icon={Building2} hint={count("corbeille") ? `${count("corbeille")} à la corbeille` : undefined} />
        <Stat label="Restos suspendus" value={n(count("suspendu"))} icon={Building2} tone={count("suspendu") ? "warn" : "neutral"} />
        <Stat label="Membres actifs" value={n(live.reduce((t, r) => t + r.nbMembres, 0))} icon={Users} />
        {stats ? <Stat label="Connectés sur 7 jours" value={n(stats.actifs7j)} icon={Wifi} /> : null}
        {stats && (
          <>
            <Stat label="Comptes" value={n(stats.comptes)} icon={Users} hint={stats.sansResto ? `${stats.sansResto} sans resto` : "tous rattachés"} />
            <Stat label="Comptes suspendus" value={n(stats.suspendus)} icon={UserX} tone={stats.suspendus ? "warn" : "neutral"} />
            <Stat label="Cases cochées, 7 jours" value={n(stats.coches7j)} icon={CheckCheck} />
            <Stat label="Cases cochées, 30 jours" value={n(stats.coches30j)} icon={Activity} />
          </>
        )}
      </section>

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Activité des restos" subtitle="Cases cochées sur 7 jours" action={<Link href="/super/restos" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink underline underline-offset-4">Tout voir</Link>} />
          {top.length === 0 ? (
            <p className="text-small text-muted">Aucun resto pour le moment.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {top.map((r) => {
                const s = restosStats[r.id];
                return (
                  <li key={r.id}>
                    <Link href={`/super/restos/${r.id}`} className="flex min-h-11 items-center gap-3 py-2">
                      <span className="inline-flex h-8 min-w-10 items-center justify-center rounded-control px-1.5 text-caption font-semibold text-white" style={{ background: r.brand.colors.primary }}>{r.sigle}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-body font-medium text-fg">{r.nom}</span>
                        <span className="block text-small text-muted">{r.nbMembres} membre{r.nbMembres > 1 ? "s" : ""} · dernière activité {ago(s?.derniereActivite ?? null)}</span>
                      </span>
                      {r.statut === "suspendu" ? <Badge tone="warn">Suspendu</Badge> : <span className="tnum text-body font-semibold text-fg">{n(s?.coches7j ?? 0)}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Dernières actions" subtitle="Le journal ne peut être ni modifié ni effacé." action={<Link href="/super/securite" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink underline underline-offset-4">Journal complet</Link>} />
          {journal.length === 0 ? (
            <p className="text-small text-muted">Rien pour le moment.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {journal.map((l) => (
                <li key={l.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0 break-words text-small text-fg">{journalText(l)}</span>
                  <span className="tnum shrink-0 text-caption text-subtle">{fmtDateTime(l.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
