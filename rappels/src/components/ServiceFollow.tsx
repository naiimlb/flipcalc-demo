"use client";

import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, ClipboardList, Clock, HandHelping, Plus } from "lucide-react";
import { Alert, Badge, ButtonLink, EmptyState, Stat, type Tone } from "@/components/ui";
import { useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { doneKey } from "@/lib/db-map";
import { fetchServiceOverview, fetchTeamPlanning, type FollowRow, type TeamPlanCell } from "@/lib/manager-data";
import { addDays, dateKey, formatServiceDate, parseDateKey, planSortKey, serviceDate, teamEndAt, timeLabel , serviceConfig } from "@/lib/service";
import { useAppState, useNowMs } from "@/lib/store";
import { OCC_LABEL, type OccStatus } from "@/lib/types";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h");

/** Teinte du badge de chaque statut (partagée avec l'historique). */
export const OCC_TONE: Record<OccStatus, Tone> = {
  todo: "neutral",
  seen: "accent",
  postponed: "warn",
  done: "ok",
  declined: "danger",
  handed: "accent",
  abandoned: "danger",
  missed: "danger",
};

type FollowData = { rows: FollowRow[] | null; plans: TeamPlanCell[]; failed: boolean };

/** Charge le suivi d'une journée, puis le rafraîchit toutes les 20 s tant que l'écran est ouvert. */
export function useServiceFollow(date: string): FollowData {
  const [rows, setRows] = useState<FollowRow[] | null>(null);
  const [plans, setPlans] = useState<TeamPlanCell[]>([]);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    Promise.all([fetchServiceOverview(date), fetchTeamPlanning(date, 1)]).then(
      ([r, p]) => {
        if (!alive) return;
        setRows(r);
        setPlans(p);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [date, tick]);
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && setTick((n) => n + 1), 20_000);
    return () => clearInterval(id);
  }, []);
  return { rows, plans, failed };
}

/** Statut affiché : une tâche pas faite dont l'équipe a fini son service devient « non faite ». */
function useShown(date: string) {
  const app = useAppState();
  const nowMs = useNowMs();
  const handover = app?.settings.handover ?? serviceConfig().handover;
  const sDate = parseDateKey(date);
  return (r: FollowRow): OccStatus => {
    if (nowMs !== null && ["todo", "seen", "postponed"].includes(r.status) && (r.letter === "J" || r.letter === "S")) {
      if (nowMs >= teamEndAt(r.letter === "J" ? "jour" : "soir", handover, sDate).getTime()) return "missed";
    }
    return r.status;
  };
}

/** Les quatre chiffres clés du service : à faire, faites, refusées, non faites. */
export function useFollowCounts(date: string, rows: FollowRow[] | null) {
  const shown = useShown(date);
  const counts = { todo: 0, done: 0, refused: 0, missed: 0 };
  for (const r of rows ?? []) {
    const s = shown(r);
    if (s === "done") counts.done++;
    else if (s === "declined") counts.refused++;
    else if (s === "missed") counts.missed++;
    else if (s === "todo" || s === "seen" || s === "postponed") counts.todo++;
  }
  return counts;
}

export function FollowStats({ counts, loading }: { counts: ReturnType<typeof useFollowCounts>; loading?: boolean }) {
  const v = (n: number) => (loading ? "–" : n);
  return (
    <section aria-label="Résumé" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Stat label="Faites" value={v(counts.done)} tone={counts.done > 0 ? "ok" : "neutral"} icon={CheckCircle2} />
      <Stat label="À faire" value={v(counts.todo)} icon={Clock} />
      <Stat label="Refusées" value={v(counts.refused)} tone={counts.refused > 0 ? "warn" : "neutral"} icon={Ban} />
      <Stat label="Non faites" value={v(counts.missed)} tone={counts.missed > 0 ? "danger" : "neutral"} icon={AlertTriangle} />
    </section>
  );
}

/**
 * Suivi du service (RESPONSABLE) : pour une journée de service, chaque tâche avec le statut de chaque caissier concerné
 * (à faire, vue, reportée, faite, refusée, transmise, abandonnée, non faite) et l'heure du dernier changement.
 * Les caissiers ne voient jamais ceci : la base refuse la lecture.
 * `data` : données déjà chargées par l'écran (l'accueil) ; sans elles, le composant charge lui-même.
 */
export function ServiceFollow({ date, data, hideSummary = false }: { date: string; data?: FollowData; hideSummary?: boolean }) {
  const own = useServiceFollow(date);
  const { rows, plans, failed } = data ?? own;
  return <ServiceFollowView date={date} rows={rows} plans={plans} failed={failed} hideSummary={hideSummary} />;
}

function ServiceFollowView({ date, rows, plans, failed, hideSummary }: FollowData & { date: string; hideSummary: boolean }) {
  const app = useAppState();
  const nowMs = useNowMs();
  const shown = useShown(date);
  const counts = useFollowCounts(date, rows);

  // Le suivi ne renvoie que l'heure de repère : « Dans la journée » se lit sur la tâche du responsable.
  const noTimeIds = useMemo(() => new Set((app?.tasks ?? []).filter((x) => x.noTime).map((x) => x.id)), [app?.tasks]);
  const asTime = (r: FollowRow) => ({ time: r.time, noTime: noTimeIds.has(r.taskId) });
  const tasks = useMemo(() => {
    const by = new Map<string, { row: FollowRow; people: FollowRow[] }>();
    for (const r of rows ?? []) {
      const g = by.get(r.taskId);
      if (g) g.people.push(r);
      else by.set(r.taskId, { row: r, people: [r] });
    }
    return [...by.values()].sort((a, b) => planSortKey({ time: a.row.time, noTime: noTimeIds.has(a.row.taskId) }) - planSortKey({ time: b.row.time, noTime: noTimeIds.has(b.row.taskId) }) || a.row.title.localeCompare(b.row.title, "fr"));
  }, [rows, noTimeIds]);

  if (!app || nowMs === null) return <Skeleton />;
  if (failed && !rows) return <Alert tone="danger">Impossible de charger le suivi. Vérifie ta connexion.</Alert>;
  if (!rows) return <Skeleton />;

  const empty = plans.filter((p) => p.team === null && !p.weekFilled);

  return (
    <div className="space-y-4">
      {empty.length > 0 && (
        <Alert
          tone="warn"
          title={`Planning pas rempli : ${empty.map((p) => p.prenom).join(", ")}`}
          action={<Link href="/equipe" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink hover:underline">Voir</Link>}
        >
          Sans planning, un caissier ne reçoit aucune tâche.
        </Alert>
      )}

      {!hideSummary && <FollowStats counts={counts} />}

      {tasks.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Aucune tâche pour ce service" text="Les tâches apparaissent ici dès qu'un caissier, d'après son planning, doit les recevoir.">
          <ButtonLink href="/tache/nouvelle" variant="primary" icon={Plus}>Créer une tâche</ButtonLink>
        </EmptyState>
      ) : (
        <ul className="grid items-start gap-3 xl:grid-cols-2">
          {tasks.map(({ row, people }) => {
            const holder = app.claims[doneKey(row.taskId, date)];
            return (
              <li key={row.taskId} className="rounded-card border border-hairline bg-surface p-4">
                <Link href={`/taches/${row.taskId}?j=${date}`} className="block">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="tnum text-heading font-semibold text-fg">{timeLabel(asTime(row))}</span>
                    {row.shareMode === "one" && <Badge tone="accent"><HandHelping size={12} strokeWidth={1.5} aria-hidden /> Un seul s&apos;en occupe{holder ? ` · ${holder.prenom}` : ""}</Badge>}
                  </p>
                  <p className="text-body font-medium text-fg">{row.title}</p>
                </Link>
                <ul className="mt-3 divide-y divide-hairline border-t border-hairline">
                  {people.map((p) => {
                    const st = shown(p);
                    return (
                      <li key={p.userId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-body">
                        <span className="text-fg">{p.userId === app.profile.id ? `${p.prenom} (toi)` : p.prenom}</span>
                        <span className="flex items-center gap-2">
                          {p.lastAt && <span className="tnum text-small text-subtle">{hhmm(p.lastAt)}</span>}
                          <Badge tone={OCC_TONE[st]}>
                            {OCC_LABEL[st]}
                            {st === "postponed" && p.postponedUntil ? ` → ${hhmm(p.postponedUntil)}` : ""}
                            {st === "handed" && p.handedTo ? ` → ${p.handedTo}` : ""}
                          </Badge>
                        </span>
                        {st === "declined" && p.reason && <span className="basis-full text-small text-muted">« {p.reason} »</span>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Journée de service par défaut (celle en cours) et navigation d'un jour à l'autre. */
export function useFollowDate(asked: string | null, nowMs: number | null): { date: string; prev: string; next: string; label: string } | null {
  if (nowMs === null) return null;
  const today = serviceDate(new Date(nowMs));
  const d = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? parseDateKey(asked) : today;
  return { date: dateKey(d), prev: dateKey(addDays(d, -1)), next: dateKey(addDays(d, 1)), label: formatServiceDate(d) };
}
