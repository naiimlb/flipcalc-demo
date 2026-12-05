"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { doneKey } from "@/lib/db-map";
import { fetchServiceOverview, fetchTeamPlanning, type FollowRow, type TeamPlanCell } from "@/lib/manager-data";
import { addDays, dateKey, formatServiceDate, parseDateKey, planSortKey, serviceDate, teamEndAt, timeLabel , serviceConfig } from "@/lib/service";
import { useAppState, useNowMs } from "@/lib/store";
import { OCC_LABEL, type OccStatus } from "@/lib/types";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h");

const TONE: Record<OccStatus, string> = {
  todo: "bg-line text-ink",
  seen: "bg-pink-soft text-pink-deep",
  postponed: "bg-pink-soft text-pink-deep",
  done: "bg-pink text-white",
  declined: "bg-ink text-white",
  handed: "bg-pink-soft text-pink-deep",
  abandoned: "bg-ink text-white",
  missed: "bg-ink text-white",
};

/**
 * Suivi du service (RESPONSABLE) : pour une journée de service, chaque tâche avec le statut de chaque caissier concerné
 * (à faire, vue, reportée, faite, refusée, transmise, abandonnée, non faite) et l'heure du dernier changement.
 * Les caissiers ne voient jamais ceci : la base refuse la lecture.
 */
export function ServiceFollow({ date }: { date: string }) {
  const app = useAppState();
  const nowMs = useNowMs();
  const [rows, setRows] = useState<FollowRow[] | null>(null);
  const [plans, setPlans] = useState<TeamPlanCell[]>([]);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);

  // Chargement, puis rafraîchissement toutes les 20 s tant que l'écran est ouvert.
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

  const handover = app?.settings.handover ?? serviceConfig().handover;
  const sDate = parseDateKey(date);

  /** Statut affiché : une tâche pas faite dont l'équipe a fini son service devient « non faite ». */
  const shown = (r: FollowRow): OccStatus => {
    if (nowMs !== null && ["todo", "seen", "postponed"].includes(r.status) && (r.letter === "J" || r.letter === "S")) {
      if (nowMs >= teamEndAt(r.letter === "J" ? "jour" : "soir", handover, sDate).getTime()) return "missed";
    }
    return r.status;
  };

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
  if (failed && !rows) return <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">Impossible de charger le suivi. Vérifie ta connexion.</p>;
  if (!rows) return <Skeleton />;

  const empty = plans.filter((p) => p.team === null && !p.weekFilled);
  const counts = { todo: 0, done: 0, refused: 0, missed: 0 };
  for (const r of rows) {
    const s = shown(r);
    if (s === "done") counts.done++;
    else if (s === "declined") counts.refused++;
    else if (s === "missed") counts.missed++;
    else if (s === "todo" || s === "seen" || s === "postponed") counts.todo++;
  }

  return (
    <div>
      {empty.length > 0 && (
        <Link href="/equipe" className="mb-4 block rounded-3xl bg-pink-soft p-4">
          <p className="text-[15px] font-extrabold text-pink-deep">📅 Planning pas rempli : {empty.map((p) => p.prenom).join(", ")}</p>
          <p className="mt-0.5 text-[13px] text-ink/80">Sans planning, un caissier ne reçoit aucune tâche. Touche pour voir.</p>
        </Link>
      )}

      <section aria-label="Résumé" className="mb-5 grid grid-cols-4 gap-2 text-center">
        {[
          ["À faire", counts.todo],
          ["Faites", counts.done],
          ["Refusées", counts.refused],
          ["Non faites", counts.missed],
        ].map(([label, n]) => (
          <div key={label as string} className="rounded-2xl bg-white p-2 shadow-card">
            <p className="h-street text-2xl text-pink">{n as number}</p>
            <p className="text-[11px] font-bold text-mute">{label as string}</p>
          </div>
        ))}
      </section>

      {tasks.length === 0 ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-card" role="status">
          <p className="text-lg font-extrabold">Aucune tâche pour ce service.</p>
          <p className="mt-1 text-sm text-mute">Les tâches apparaissent ici dès qu&apos;un caissier, d&apos;après son planning, doit les recevoir.</p>
          <Link href="/tache/nouvelle" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Créer une tâche</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {tasks.map(({ row, people }) => {
            const holder = app.claims[doneKey(row.taskId, date)];
            return (
              <li key={row.taskId} className="rounded-3xl bg-white p-4 shadow-card">
                <Link href={`/taches/${row.taskId}?j=${date}`} className="block">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-extrabold tabular-nums text-pink-deep">{timeLabel(asTime(row))}</span>
                    {row.shareMode === "one" && <span className="rounded-full bg-pink-soft px-2 py-0.5 text-[11px] font-bold text-pink-deep">🙋 un seul s&apos;en occupe{holder ? ` · ${holder.prenom}` : ""}</span>}
                  </p>
                  <p className="text-[17px] font-bold leading-snug">{row.title}</p>
                </Link>
                <ul className="mt-2 space-y-1.5">
                  {people.map((p) => {
                    const st = shown(p);
                    return (
                      <li key={p.userId} className="flex flex-wrap items-center justify-between gap-2 text-[15px]">
                        <span className="font-bold">{p.userId === app.profile.id ? `${p.prenom} (toi)` : p.prenom}</span>
                        <span className="flex items-center gap-2">
                          {p.lastAt && <span className="text-xs font-semibold text-mute">{hhmm(p.lastAt)}</span>}
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${TONE[st]}`}>
                            {OCC_LABEL[st]}
                            {st === "postponed" && p.postponedUntil ? ` → ${hhmm(p.postponedUntil)}` : ""}
                            {st === "handed" && p.handedTo ? ` → ${p.handedTo}` : ""}
                          </span>
                        </span>
                        {st === "declined" && p.reason && <span className="basis-full text-[13px] text-mute">« {p.reason} »</span>}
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
