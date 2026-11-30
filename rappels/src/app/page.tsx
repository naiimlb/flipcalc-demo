"use client";

import Link from "next/link";
import { Fragment } from "react";
import { EmptyTasks } from "@/components/EmptyTasks";
import { Header } from "@/components/Header";
import { InstallHint } from "@/components/InstallHint";
import { ServiceFollow } from "@/components/ServiceFollow";
import { Skeleton } from "@/components/Skeleton";
import { TaskRow } from "@/components/TaskRow";
import { TeamBadge } from "@/components/TeamBadge";
import { claimedByOther, dateKey, dayPlanFor, formatServiceDate, formatTime, isOutsideService, isServiceLive, planForService, serviceDate, visiblePlan } from "@/lib/service";
import { useAppState, useNowMs } from "@/lib/store";
import { setTaskDone } from "@/lib/task-actions";
import { isLockedForTick } from "@/lib/task-guard";
import { acceptedTransferKeys } from "@/lib/transfers";
import { OCC_LABEL } from "@/lib/types";

/** Accueil du RESPONSABLE : le suivi du service en cours (qui en est où), et les raccourcis pour gérer tâches et planning. */
function ManagerHome() {
  const state = useAppState();
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;
  const sDate = serviceDate(new Date(nowMs));
  const outOfHours = state.tasks.filter((t) => isOutsideService(t.time));
  // Le responsable peut cocher lui-même les tâches du jour (pour lui : les caissiers ne le voient pas).
  const mine = planForService(state.tasks, sDate);
  const mineDone = mine.filter((p) => state.done[p.key]).length;
  const live = isServiceLive(new Date(nowMs));
  const btn = "flex min-h-14 flex-1 items-center justify-center rounded-full text-[15px] font-extrabold";
  return (
    <>
      <Header title={`Salut ${state.profile.prenom} 👋`} />
      <InstallHint dismissible />
      <div className="mb-5 flex gap-3">
        <Link href="/tache/nouvelle" className={`${btn} bg-pink text-white shadow-pop active:scale-[0.98]`}>+ Nouvelle tâche</Link>
        <Link href="/equipe" className={`${btn} border-2 border-pink bg-white text-pink-deep`}>📅 Planning équipe</Link>
      </div>
      {outOfHours.length > 0 && (
        <section role="status" className="mb-5 rounded-3xl bg-pink-soft p-4">
          <p className="text-[15px] font-extrabold text-pink-deep">
            ⚠️ {outOfHours.length} tâche{outOfHours.length > 1 ? "s ont" : " a"} une heure hors des horaires (entre 02h et 10h30)
          </p>
          <p className="mt-1 text-sm text-ink/80">Les horaires sont 11h → 2h. Corrige l&apos;heure (rien n&apos;est supprimé) :</p>
          <ul className="mt-2 space-y-1">
            {outOfHours.slice(0, 4).map((t) => (
              <li key={t.id}>
                <Link href={`/tache/${t.id}`} className="inline-flex min-h-11 items-center text-[15px] font-bold text-pink-deep underline">
                  {formatTime(t.time)} · {t.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mine.length > 0 && (
        <section aria-label="À cocher" className="mb-6">
          <div className="mb-3 flex items-end justify-between gap-2">
            <h2 className="h-street text-2xl">À cocher</h2>
            <span className="text-sm font-extrabold text-pink-deep">{mineDone}/{mine.length} faites</span>
          </div>
          <ul className="space-y-3">
            {mine.map((p) => (
              <TaskRow
                key={p.key}
                planned={p}
                done={!!state.done[p.key]}
                lateBy={live ? nowMs - p.at.getTime() : 0}
                onToggle={() => void setTaskDone(p.task, p.key.split("@")[1]!, !state.done[p.key])}
              />
            ))}
          </ul>
        </section>
      )}
      <div className="mb-3 flex items-end justify-between gap-2">
        <div>
          <h2 className="h-street text-2xl">Suivi du service</h2>
          <p className="text-[13px] font-semibold text-mute">Journée du {formatServiceDate(sDate)}</p>
        </div>
        <Link href={`/suivi?j=${dateKey(sDate)}`} className="inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline">Autres jours</Link>
      </div>
      {state.tasks.length === 0 ? <EmptyTasks fab={false} /> : <ServiceFollow date={dateKey(sDate)} />}
    </>
  );
}

/** Accueil du CAISSIER : les tâches qui lui arrivent d'après son planning. Il ne crée rien : il agit sur ce qu'il reçoit. */
function CashierToday() {
  const state = useAppState();
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;

  const now = new Date(nowMs);
  const sDate = serviceDate(now);
  const uid = state.profile.id;
  const planning = { week: state.settings.schedule, days: state.planDays };
  const dp = dayPlanFor(planning, sDate);
  const planningEmpty = !state.settings.schedule && Object.keys(state.planDays).length === 0;
  // Uniquement les tâches de MON équipe ce jour-là d'après MON planning (vide ou repos : rien).
  const transferIn = acceptedTransferKeys(state.transfers, uid);
  const plan = visiblePlan(state.tasks, sDate, planning, transferIn);
  const live = isServiceLive(now);
  // Mode « un seul s'en occupe » : une tâche prise par un collègue est grisée et ne compte plus pour moi.
  const takenBy = (key: string) => claimedByOther(state.claims, key, uid)?.prenom;
  const outcomeLabel = (key: string) => (state.outcomes[key] ? OCC_LABEL[state.outcomes[key]!.status] : undefined);
  // Refusées, transmises ou abandonnées : grisées, elles ne comptent ni dans la progression ni dans les retards.
  const mine = plan.filter((p) => !takenBy(p.key) && !state.outcomes[p.key]);
  const doneCount = mine.filter((p) => state.done[p.key]).length;
  const lateCount = mine.filter((p) => !state.done[p.key] && p.at.getTime() < nowMs).length;
  const percent = mine.length ? Math.round((doneCount / mine.length) * 100) : 0;
  const firstAfterMidnight = plan.findIndex((p) => p.afterMidnight);

  const toggle = (p: (typeof plan)[number]) => {
    if (isLockedForTick(takenBy(p.key), state.outcomes[p.key])) return; // refusée / transmise / abandonnée : on la rouvre depuis sa page
    void setTaskDone(p.task, p.key.split("@")[1]!, !state.done[p.key]);
  };

  return (
    <>
      <Header title={`Salut ${state.profile.prenom} 👋`} />

      <InstallHint dismissible />

      {planningEmpty && (
        <Link href="/planning" className="mb-4 block rounded-3xl bg-pink-soft p-4">
          <p className="text-[15px] font-extrabold text-pink-deep">📅 Remplis ton planning pour recevoir tes tâches</p>
          <p className="mt-0.5 text-[13px] text-ink/80">Sans planning, aucune tâche ne t&apos;arrive. Touche pour le remplir.</p>
        </Link>
      )}

      <section aria-label="Progression" className="mb-5 rounded-3xl bg-white p-4 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-mute">Journée du {formatServiceDate(sDate)}</p>
            <p className="mt-0.5 text-xs font-semibold text-mute">
              {live ? "🔥 Service en cours · 11h → 2h" : "⏳ Le service démarre à 11h"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link href={`/bilan?j=${dateKey(sDate)}`} aria-label="Bilan du service" className="flex min-h-11 items-center rounded-full border-2 border-line px-3 text-xs font-extrabold">📋 Bilan</Link>
            <Link href="/planning" aria-label="Mon planning" className="flex min-h-11 items-center">
              {dp && dp !== "-" ? <TeamBadge plan={dp} /> : <span className="rounded-full border-2 border-pink px-3 py-1 text-xs font-extrabold text-pink-deep">Mon planning</span>}
            </Link>
          </div>
        </div>
        <div className="mt-3 flex items-end justify-between">
          <p className="h-street text-4xl">
            <span className="text-pink">{doneCount}</span>/{mine.length} <span className="text-2xl">faites</span>
          </p>
          {lateCount > 0 && (
            <span className="rounded-full bg-ink px-3 py-1 text-xs font-extrabold text-white">
              {lateCount} en retard
            </span>
          )}
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={mine.length}
          aria-valuenow={doneCount}
          aria-label={`${doneCount} tâches faites sur ${mine.length}`}
          className="mt-3 h-4 overflow-hidden rounded-full bg-pink-soft"
        >
          <div className="h-full rounded-full bg-pink transition-all duration-500" style={{ width: `${percent}%` }} />
        </div>
        {mine.length > 0 && doneCount === mine.length && (
          <p className="mt-3 text-sm font-extrabold text-pink-deep">Service bouclé, bien joué 🔥</p>
        )}
      </section>

      {plan.length === 0 ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-card" role="status">
          {dp === "R" && <p className="text-lg font-extrabold">Tu es de repos aujourd&apos;hui 😴</p>}
          <p className={dp === "R" ? "mt-1 text-sm text-mute" : "text-lg font-extrabold leading-snug"}>Aucune tâche pour l&apos;instant. Repose-toi ou vérifie ton planning.</p>
          <Link href="/planning" className="mt-4 inline-flex min-h-12 items-center rounded-full border-2 border-pink bg-white px-5 text-sm font-extrabold text-pink-deep">📅 Mon planning</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {plan.map((p, i) => {
            const late = live && !p.task.transferOnly ? nowMs - p.at.getTime() : 0;
            return (
              <Fragment key={p.key}>
                {i === firstAfterMidnight && (
                  <li aria-hidden className="flex items-center gap-3 pt-2 text-xs font-extrabold uppercase tracking-wide text-mute">
                    <span className="h-px flex-1 bg-line" />🌙 Après minuit
                    <span className="h-px flex-1 bg-line" />
                  </li>
                )}
                <TaskRow planned={p} done={!!state.done[p.key]} lateBy={late} onToggle={() => toggle(p)} takenBy={takenBy(p.key)} outcomeLabel={outcomeLabel(p.key)} />
              </Fragment>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function TodayPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  return state.profile.role === "responsable" ? <ManagerHome /> : <CashierToday />;
}
