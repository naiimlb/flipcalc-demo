"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Inbox, Moon, PartyPopper, Send, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { Alert, Badge, Button, ButtonLink, Card, CategoryIcon, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
import { closureKey } from "@/lib/db-map";
import { TransferSheet } from "@/components/TransferSheet";
import { pendingTasks, type BilanInput } from "@/lib/bilan";
import { dateKey, formatServiceDate, myTeam, nextShift, parseDateKey, serviceDate, TEAM_LABEL, timeLabel, type PlannedTask, type Team , serviceConfig } from "@/lib/service";
import { planningOf, refreshStore, useAppState } from "@/lib/store";
import { abandonTask } from "@/lib/task-actions";
import { showToast } from "@/lib/toast";
import { acceptedTransferKeys, openBilan } from "@/lib/transfers";
import { OCC_LABEL, type OccStatus } from "@/lib/types";

function Bilan() {
  const state = useAppState();
  const params = useSearchParams();
  const [sheet, setSheet] = useState<PlannedTask[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ all: true } | { one: PlannedTask } | null>(null);
  const opened = useRef<string | null>(null);

  const asked = params.get("j");
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : dateKey(serviceDate(new Date()));

  // Ouvrir le bilan : pas de second rappel.
  useEffect(() => {
    if (!state || opened.current === date) return;
    opened.current = date;
    void openBilan(date);
  }, [state, date]);

  if (!state) return <Skeleton />;
  const uid = state.profile.id;
  const sDate = parseDateKey(date);
  const e = params.get("e");
  const team: Team = e === "jour" || e === "soir" ? e : (myTeam(planningOf(state), sDate) ?? "soir");

  const input: BilanInput = {
    tasks: state.tasks,
    uid,
    handover: state.settings.handover,
    transferIn: acceptedTransferKeys(state.transfers, uid),
    isDone: (k) => !!state.done[k],
    holder: (k) => state.claims[k]?.userId,
    outcome: (k) => state.outcomes[k]?.status,
  };
  const pending = pendingTasks(input, sDate, team);
  const closure = state.closures[closureKey(date, team)]; // bilan enregistré à la fin de l'équipe
  const next = nextShift(team, sDate);
  const nextLabel = next.team === "soir" ? "l'équipe Soir" : "l'équipe Jour";

  // Déjà traitées : tâches transmises, refusées, abandonnées ce jour-là.
  const treated = Object.entries(state.outcomes)
    .filter(([k]) => k.endsWith(`@${date}`))
    .map(([k, o]) => ({ key: k, task: state.tasks.find((t) => t.id === k.split("@")[0]), status: o.status as OccStatus, reason: o.reason }))
    .filter((x) => x.task);
  const transferInfo = (taskId: string) => {
    const rows = state.transfers.filter((t) => t.fromUser === uid && t.taskId === taskId && t.serviceDate === date);
    if (rows.length === 0) return "";
    const acc = rows.find((r) => r.status === "accepted");
    if (acc) return `acceptée par ${acc.toPrenom}`;
    return rows[0]!.wholeTeam ? "en attente (toute l'équipe)" : `en attente de ${rows[0]!.toPrenom}`;
  };

  async function dropAll(list: PlannedTask[]) {
    setBusy(true);
    let ok = 0;
    for (const p of list) if (await abandonTask(p.task, date)) ok++;
    await refreshStore(true);
    setBusy(false);
    if (ok) showToast("Abandonnées", `${ok} tâche${ok > 1 ? "s" : ""} laissée${ok > 1 ? "s" : ""} tomber. Tout est dans l'historique.`);
  }

  async function dropOne(p: PlannedTask) {
    setBusy(true);
    if (await abandonTask(p.task, date)) {
      await refreshStore(true);
      showToast("Abandonnée", "Elle reste dans l'historique.");
    }
    setBusy(false);
  }

  const closedAt = closure ? new Date(closure.closedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h") : "";

  return (
    <>
      <PageHeader
        title="Bilan du service"
        subtitle={`${TEAM_LABEL[team]} · journée du ${formatServiceDate(sDate)}`}
        actions={<ButtonLink href="/historique" variant="secondary">Voir l&apos;historique</ButtonLink>}
      />

      {closure && (
        <div className="mb-4">
          <Alert tone="ok">
            Bilan enregistré à {closedAt} : {closure.done} faite{closure.done > 1 ? "s" : ""} · {closure.missed} non faite{closure.missed > 1 ? "s" : ""}
            {closure.declined + closure.handed + closure.abandoned > 0 ? ` · ${closure.declined + closure.handed + closure.abandoned} refusée(s), transmise(s) ou abandonnée(s)` : ""}
          </Alert>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0">
          {pending.length === 0 ? (
            <EmptyState icon={PartyPopper} title="Tout est fait" text="Aucune tâche non faite pour ton équipe." />
          ) : (
            <>
              <Card className="mb-4" aria-label="Actions groupées">
                <p className="tnum text-display font-semibold text-fg">
                  <span className="text-accent-ink">{pending.length}</span> non faite{pending.length > 1 ? "s" : ""}
                </p>
                <div className="mt-3 grid gap-2 sm:max-w-md">
                  <Button variant="primary" icon={Send} disabled={busy} onClick={() => setSheet(pending)}>Tout transmettre à la prochaine équipe</Button>
                  <Button variant="secondary" icon={Trash2} disabled={busy} onClick={() => setAsk({ all: true })}>Tout laisser tomber</Button>
                </div>
              </Card>

              <ul className="space-y-3">
                {pending.map((p) => (
                  <li key={p.key}>
                    <Card>
                      <Link href={`/taches/${p.task.id}?j=${date}`} className="block" aria-label={`Détail : ${p.task.title}`}>
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="tnum text-heading font-semibold text-fg">{timeLabel(p.task)}</span>
                          {p.afterMidnight && <Badge tone="neutral"><Moon size={12} strokeWidth={1.5} aria-hidden /> nuit</Badge>}
                          {p.task.transferOnly && <Badge tone="accent"><Inbox size={12} strokeWidth={1.5} aria-hidden /> transmise</Badge>}
                        </p>
                        <p className="mt-0.5 text-body font-medium text-fg">{p.task.title}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-small text-muted"><CategoryIcon category={p.task.category} size={14} /> {p.task.category}</p>
                      </Link>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <Button variant="primary" icon={Send} disabled={busy} onClick={() => setSheet([p])}>Transmettre au prochain caissier</Button>
                        <Button variant="secondary" icon={Trash2} disabled={busy} onClick={() => setAsk({ one: p })}>Laisser tomber</Button>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-small text-subtle">Si tu ne fais rien, elles restent dans l&apos;historique comme « non faites ».</p>
            </>
          )}
        </div>

        {treated.length > 0 && (
          <section aria-label="Déjà traitées" className="min-w-0">
            <SectionTitle>Déjà traitées</SectionTitle>
            <ul className="space-y-2">
              {treated.map((x) => (
                <li key={x.key}>
                  <Link href={`/taches/${x.task!.id}?j=${date}`} className="block rounded-card border border-hairline bg-surface p-3 transition-colors hover:bg-surface-2">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body font-medium text-fg">{x.task!.title}</span>
                      <Badge tone="neutral">{OCC_LABEL[x.status]}</Badge>
                    </span>
                    <span className="mt-0.5 block text-small text-muted">
                      {x.status === "handed" ? `À ${nextLabel} · ${transferInfo(x.task!.id)}` : x.reason ?? ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {sheet && <TransferSheet tasks={sheet} date={date} team={team} onClose={() => setSheet(null)} />}
      {ask && "all" in ask && (
        <Confirm danger title="Tout laisser tomber ?" text={`Les ${pending.length} tâches non faites restent dans l'historique comme « abandonnées ».`} yes="Laisser tomber" onYes={() => dropAll(pending)} onClose={() => setAsk(null)} />
      )}
      {ask && "one" in ask && (
        <Confirm danger title="Laisser tomber cette tâche ?" text={`« ${ask.one.task.title} » reste dans l'historique comme « abandonnée ».`} yes="Laisser tomber" onYes={() => dropOne(ask.one)} onClose={() => setAsk(null)} />
      )}
    </>
  );
}

export default function BilanPage() {
  return (
      <Suspense fallback={<Skeleton />}>
        <Bilan />
      </Suspense>
  );
}
