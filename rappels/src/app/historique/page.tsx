"use client";

import Link from "next/link";
import { History as HistoryIcon } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { OCC_TONE } from "@/components/ServiceFollow";
import { Badge, BackLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { historyStatus, shiftOver } from "@/lib/bilan";
import { addDays, dateKey, formatServiceDate, planForService, serviceDate, timeLabel, visiblePlan } from "@/lib/service";
import { planningOf, useAppState, useNowMs } from "@/lib/store";
import { acceptedTransferKeys } from "@/lib/transfers";
import { OCC_LABEL, type OccStatus } from "@/lib/types";

const DAYS = 14;

/** Historique des 14 derniers jours de service : faite, refusée, transmise, abandonnée ou non faite. */
function History() {
  const state = useAppState();
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;
  const now = new Date(nowMs);
  const today = serviceDate(now);
  const transferIn = acceptedTransferKeys(state.transfers, state.profile.id);

  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, -i)).map((d) => {
    const plan = visiblePlan(state.tasks, d, planningOf(state), transferIn);
    // Un jour de repos n'a pas de tâches, mais une tâche refusée ou abandonnée y reste visible.
    const key = dateKey(d);
    // Pas d'historique avant la création de la tâche ; pour une tâche qu'on m'a transmise : seulement les jours où j'ai agi.
    const known = (p: (typeof plan)[number]) =>
      !!state.outcomes[p.key] || !!state.done[p.key] || (!p.task.transferOnly && (!p.task.createdAt || key >= dateKey(serviceDate(new Date(p.task.createdAt)))));
    const all = (plan.length ? plan : planForService(state.tasks, d, transferIn)).filter(known);
    const over = shiftOver(now, d, planningOf(state), state.settings.handover);
    return {
      d,
      rows: all.map((p) => ({ p, status: historyStatus({ done: !!state.done[p.key], outcome: state.outcomes[p.key], over }) })),
    };
  }).filter((x) => x.rows.length > 0);

  return (
    <>
      <div className="mb-3"><BackLink href="/bilan" label="Retour au bilan" /></div>
      <PageHeader title="Historique" subtitle={`Les ${DAYS} derniers jours de service`} />
      {days.length === 0 ? (
        <EmptyState icon={HistoryIcon} title="Rien pour l'instant" text={`Les ${DAYS} derniers jours apparaîtront ici.`} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {days.map(({ d, rows }) => {
            const count = (s: OccStatus) => rows.filter((r) => r.status === s).length;
            return (
              <Card key={dateKey(d)} as="section" pad={false} aria-label={formatServiceDate(d)}>
                <h2 className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline px-4 py-3 text-heading font-semibold text-fg">
                  <span className="first-letter:uppercase">{formatServiceDate(d)}</span>
                  <span className="text-small font-normal text-muted">
                    {count("done")} faite{count("done") > 1 ? "s" : ""}
                    {count("missed") ? ` · ${count("missed")} non faite${count("missed") > 1 ? "s" : ""}` : ""}
                  </span>
                </h2>
                <ul className="divide-y divide-hairline">
                  {rows.map(({ p, status }) => (
                    <li key={p.key}>
                      <Link href={`/taches/${p.task.id}?j=${dateKey(d)}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2">
                        <span className="min-w-0">
                          <span className="tnum text-small text-muted">{timeLabel(p.task)}</span>
                          <span className="block text-body font-medium text-fg">{p.task.title}</span>
                          {state.outcomes[p.key]?.reason && <span className="block text-caption text-subtle">{state.outcomes[p.key]!.reason}</span>}
                        </span>
                        <Badge tone={OCC_TONE[status]}>{OCC_LABEL[status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

export default function HistoryPage() {
  return <History />;
}
