"use client";

import { StockEntry } from "@/components/stock/StockEntry";
import Link from "next/link";
import { Fragment } from "react";
import { EmptyTasks } from "@/components/EmptyTasks";
import { Header } from "@/components/Header";
import { InstallHint } from "@/components/InstallHint";
import { MyMissions } from "@/components/MyMissions";
import { ServiceFollow } from "@/components/ServiceFollow";
import { Skeleton } from "@/components/Skeleton";
import { TaskRow } from "@/components/TaskRow";
import { TeamBadge } from "@/components/TeamBadge";
import { pendingTasks } from "@/lib/bilan";
import { closureKey } from "@/lib/db-map";
import { useFlip } from "@/lib/flip";
import { addDays, claimedByOther, dateKey, dayPlanFor, formatMinutes, formatServiceDate, formatTime, isOutsideService, serviceHoursLabel, shortHour, isServiceLive, myTeam, nextWorkDay, serviceDate, slotInstant, teamEndAt, teamRange, TEAM_LABEL, visiblePlan , serviceConfig } from "@/lib/service";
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
  const btn = "flex min-h-14 flex-1 items-center justify-center rounded-full text-[15px] font-extrabold";
  return (
    <>
      <Header title={`Salut ${state.profile.prenom} 👋`} />
      <InstallHint dismissible />
      <StockEntry />
      <div className="mb-5 flex gap-3">
        <Link href="/tache/nouvelle" className={`${btn} bg-pink text-white shadow-pop`}>+ Nouvelle tâche</Link>
        <Link href="/equipe" className={`${btn} border-2 border-pink bg-white text-pink-deep`}>📅 Planning équipe</Link>
      </div>
      {outOfHours.length > 0 && (
        <section role="status" className="mb-5 rounded-3xl bg-pink-soft p-4">
          <p className="text-[15px] font-extrabold text-pink-deep">
            ⚠️ {outOfHours.length} tâche{outOfHours.length > 1 ? "s ont" : " a"} une heure hors des horaires (entre {formatMinutes(serviceConfig().end)} et {formatMinutes(serviceConfig().prep)})
          </p>
          <p className="mt-1 text-sm text-ink/80">Les horaires sont {serviceHoursLabel()}. Corrige l&apos;heure (rien n&apos;est supprimé) :</p>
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
      <section aria-label="Mes tâches" className="mb-8">
        <div className="mb-3 flex items-end justify-between gap-2">
          <h2 className="h-street text-2xl">Mes tâches</h2>
          <Link href="/planning" className="inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline">Mon planning</Link>
        </div>
        <MyTasks />
      </section>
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

/**
 * Les tâches de MA journée, d'après MON planning (caissier comme responsable : le responsable travaille aussi en salle) :
 * progression, liste à cocher, bandeau « Remplis ton planning » si rien n'est rempli.
 */
function MyTasks() {
  const state = useAppState();
  const nowMs = useNowMs();
  const flipRef = useFlip<HTMLUListElement>(); // les cartes glissent à leur nouvelle place (ajout, retrait, ordre)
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
  const lateCount = mine.filter((p) => !p.task.noTime && !state.done[p.key] && p.at.getTime() < nowMs).length; // « Dans la journée » n'est jamais en retard
  const percent = mine.length ? Math.round((doneCount / mine.length) * 100) : 0;
  const firstAfterMidnightOf = (items: typeof plan) => items.findIndex((p) => p.afterMidnight);
  const firstNoTimeOf = (items: typeof plan) => items.findIndex((p) => p.task.noTime); // les tâches sans heure viennent en dernier

  // Fin de MON service : le bilan s'enregistre tout seul et l'écran passe en mode repos jusqu'à mon prochain jour de travail.
  //  - équipe Jour : après la relève ; - équipe Soir (fin du service, la journée bascule) : tant que mon prochain service n'a pas commencé.
  const handover = state.settings.handover;
  const team = myTeam(planning, sDate);
  const prevDay = addDays(sDate, -1);
  const prevTeam = myTeam(planning, prevDay);
  const todayStart = team ? slotInstant(sDate, teamRange(team, handover)[0]).getTime() : Infinity;
  // (un jour de repos garde son écran « Tu es de repos » : le bilan de la veille reste dans « Bilan » et « Historique »)
  const afterNight = prevTeam === "soir" && team !== null && nowMs < todayStart;
  const overToday = team !== null && nowMs >= teamEndAt(team, handover, sDate).getTime();
  const over = overToday || afterNight;
  const closedDay = afterNight ? prevDay : sDate;
  const closedTeam = afterNight ? "soir" : team;
  const next = nextWorkDay(planning, afterNight ? prevDay : sDate); // après la nuit : « aujourd'hui » compte si mon service n'a pas commencé
  const nextText = next ? `${formatServiceDate(next.date)} · ${TEAM_LABEL[next.team === "jour" ? "jour" : "soir"]}` : null;
  const closedPlan = closedDay === sDate ? plan : visiblePlan(state.tasks, closedDay, planning, transferIn);
  const closure = closedTeam ? state.closures[closureKey(dateKey(closedDay), closedTeam)] : undefined;
  const missedNow = closedTeam
    ? pendingTasks({ tasks: state.tasks, uid, handover, transferIn, isDone: (k) => !!state.done[k], holder: (k) => state.claims[k]?.userId, outcome: (k) => state.outcomes[k]?.status }, closedDay, closedTeam)
    : [];
  const summary = closure
    ? { done: closure.done, missed: closure.missed, other: closure.declined + closure.handed + closure.abandoned, missedTitles: closure.missedTasks.map((t) => t.title) }
    : { done: closedPlan.filter((p) => state.done[p.key]).length, missed: missedNow.length, other: closedPlan.filter((p) => state.outcomes[p.key]).length, missedTitles: missedNow.map((p) => p.task.title) };

  const toggle = (p: (typeof plan)[number]) => {
    if (isLockedForTick(takenBy(p.key), state.outcomes[p.key])) return; // refusée / transmise / abandonnée : on la rouvre depuis sa page
    void setTaskDone(p.task, p.key.split("@")[1]!, !state.done[p.key]);
  };

  const listOf = (items: typeof plan) => (
    <ul ref={flipRef} className="space-y-3">
      {items.map((p, i) => {
        const late = live && !p.task.transferOnly && !p.task.noTime ? nowMs - p.at.getTime() : 0;
        return (
          <Fragment key={p.key}>
            {i === firstAfterMidnightOf(items) && (
              <li aria-hidden className="flex items-center gap-3 pt-2 text-xs font-extrabold uppercase tracking-wide text-mute">
                <span className="h-px flex-1 bg-line" />🌙 Après minuit
                <span className="h-px flex-1 bg-line" />
              </li>
            )}
            {i === firstNoTimeOf(items) && (
              <li aria-hidden className="flex items-center gap-3 pt-2 text-xs font-extrabold uppercase tracking-wide text-mute">
                <span className="h-px flex-1 bg-line" />🕐 Dans la journée
                <span className="h-px flex-1 bg-line" />
              </li>
            )}
            <TaskRow planned={p} index={i} done={!!state.done[p.key]} lateBy={late} onToggle={() => toggle(p)} takenBy={takenBy(p.key)} outcomeLabel={outcomeLabel(p.key)} />
          </Fragment>
        );
      })}
    </ul>
  );

  if (over && closedTeam) {
    return (
      <>
        <StockEntry />
        <section aria-label="Service terminé" className="rounded-3xl bg-white p-5 shadow-card">
          <p className="text-sm font-bold text-mute">Journée du {formatServiceDate(closedDay)} · {TEAM_LABEL[closedTeam]}</p>
          <h2 className="h-street mt-1 text-3xl">✅ Service terminé</h2>
          <p className="mt-1 text-sm font-semibold text-mute">
            {closure ? `Bilan enregistré à ${new Date(closure.closedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h")}` : "Bilan en cours d'enregistrement…"}
          </p>
          <p className="mt-3 text-lg font-extrabold">
            <span className="text-pink">{summary.done}</span> faite{summary.done > 1 ? "s" : ""} · <span className={summary.missed ? "text-pink-deep" : ""}>{summary.missed}</span> non faite{summary.missed > 1 ? "s" : ""}
            {summary.other > 0 && <span className="text-mute"> · {summary.other} refusée{summary.other > 1 ? "s" : ""}, transmise{summary.other > 1 ? "s" : ""} ou abandonnée{summary.other > 1 ? "s" : ""}</span>}
          </p>
          {summary.missedTitles.length > 0 && (
            <p className="mt-1 text-[13px] font-medium text-mute">Non faites : {summary.missedTitles.slice(0, 3).join(" · ")}{summary.missedTitles.length > 3 ? ` · +${summary.missedTitles.length - 3}` : ""}</p>
          )}
          <Link href={`/bilan?j=${dateKey(closedDay)}&e=${closedTeam}`} className="mt-4 flex min-h-12 items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">📋 Voir le bilan</Link>
        </section>
        <section aria-label="Mode repos" className="mt-4 rounded-3xl bg-pink-soft p-5 text-center" role="status">
          <p className="text-lg font-extrabold">😴 Mode repos</p>
          <p className="mt-1 text-[15px] font-semibold text-ink/80">
            {nextText ? <>Tes tâches reviennent à ton prochain jour de travail :<br /><span className="font-extrabold text-pink-deep first-letter:uppercase">{nextText}</span></> : "Remplis ton planning pour voir ton prochain jour de travail."}
          </p>
          <Link href="/planning" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline">📅 Mon planning</Link>
        </section>
        {afterNight && plan.length > 0 && (
          <details className="mt-4 rounded-3xl bg-white p-4 shadow-card">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-extrabold uppercase tracking-wide">Tes tâches de ce service ({plan.length})</summary>
            <div className="mt-3">{listOf(plan)}</div>
          </details>
        )}
        {closedPlan.length > 0 && (
          <details className="mt-4 rounded-3xl bg-white p-4 shadow-card">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-extrabold uppercase tracking-wide">Revoir les tâches du service ({closedPlan.length})</summary>
            <div className="mt-3">{listOf(closedPlan)}</div>
          </details>
        )}
      </>
    );
  }

  return (
    <>
      <StockEntry />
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
              {live ? `🔥 Service en cours · ${serviceHoursLabel()}` : `⏳ Le service démarre à ${shortHour(serviceConfig().open)}`}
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
            <span key={lateCount} className="badge-pulse rounded-full bg-ink px-3 py-1 text-xs font-extrabold text-white">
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
          {/* La barre se remplit en glissant (transform) : aucun recalcul de mise en page. */}
          <div className="h-full w-full rounded-full bg-pink transition-transform duration-[var(--dur-slow)] ease-[var(--ease-out)]" style={{ transform: `translateX(${percent - 100}%)` }} />
        </div>
        {mine.length > 0 && doneCount === mine.length && (
          <p className="mt-3 text-sm font-extrabold text-pink-deep">Service bouclé, bien joué 🔥</p>
        )}
      </section>

      {plan.length === 0 ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-card" role="status">
          {dp === "R" && <p className="text-lg font-extrabold">Tu es de repos aujourd&apos;hui 😴</p>}
          <p className={dp === "R" ? "mt-1 text-sm text-mute" : "text-lg font-extrabold leading-snug"}>Aucune tâche pour l&apos;instant. Repose-toi ou vérifie ton planning.</p>
          {nextText && dp === "R" && <p className="mt-2 text-sm font-semibold text-ink/80">Prochain jour de travail : <span className="font-extrabold text-pink-deep">{nextText}</span></p>}
          <Link href="/planning" className="mt-4 inline-flex min-h-12 items-center rounded-full border-2 border-pink bg-white px-5 text-sm font-extrabold text-pink-deep">📅 Mon planning</Link>
        </div>
      ) : (
        listOf(plan)
      )}
      <MyMissions />
    </>
  );
}

/** Accueil du CAISSIER : les tâches qui lui arrivent d'après son planning. Il ne crée rien : il agit sur ce qu'il reçoit. */
function CashierToday() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  return (
    <>
      <Header title={`Salut ${state.profile.prenom} 👋`} />
      <InstallHint dismissible />
      <MyTasks />
    </>
  );
}

export default function TodayPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  return state.profile.role === "responsable" ? <ManagerHome /> : <CashierToday />;
}
