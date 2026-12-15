"use client";

import { CoursesEntry } from "@/components/courses/CoursesEntry";
import { StockEntry } from "@/components/stock/StockEntry";
import Link from "next/link";
import { Fragment } from "react";
import { CalendarDays, CheckCircle2, Flame, Moon, MoonStar, Plus, Hourglass, ClipboardList, Clock } from "lucide-react";
import { EmptyTasks } from "@/components/EmptyTasks";
import { InstallHint } from "@/components/InstallHint";
import { MyMissions } from "@/components/MyMissions";
import { FollowStats, ServiceFollow, useFollowCounts, useServiceFollow } from "@/components/ServiceFollow";
import { Skeleton } from "@/components/Skeleton";
import { TaskRow } from "@/components/TaskRow";
import { TeamBadge } from "@/components/TeamBadge";
import { Alert, ButtonLink, Card, EmptyState, PageHeader, Progress, SectionTitle } from "@/components/ui";
import { pendingTasks } from "@/lib/bilan";
import { closureKey } from "@/lib/db-map";
import { useFlip } from "@/lib/flip";
import { addDays, claimedByOther, dateKey, dayPlanFor, formatMinutes, formatServiceDate, formatTime, isOutsideService, serviceHoursLabel, shortHour, isServiceLive, myTeam, nextWorkDay, serviceDate, slotInstant, teamEndAt, teamRange, TEAM_LABEL, visiblePlan , serviceConfig } from "@/lib/service";
import { useAppState, useNowMs } from "@/lib/store";
import { setTaskDone } from "@/lib/task-actions";
import { isLockedForTick } from "@/lib/task-guard";
import { acceptedTransferKeys } from "@/lib/transfers";
import { OCC_LABEL } from "@/lib/types";

/** Accueil du RESPONSABLE : les chiffres du service en cours, mes tâches et le suivi de l'équipe, côte à côte sur grand écran. */
function ManagerHome() {
  const state = useAppState();
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;
  return <ManagerHomeReady state={state} nowMs={nowMs} />;
}

function ManagerHomeReady({ state, nowMs }: { state: NonNullable<ReturnType<typeof useAppState>>; nowMs: number }) {
  const sDate = serviceDate(new Date(nowMs));
  const day = dateKey(sDate);
  const follow = useServiceFollow(day);
  const counts = useFollowCounts(day, follow.rows);
  const outOfHours = state.tasks.filter((t) => isOutsideService(t.time));
  return (
    <>
      <PageHeader
        title={`Bonjour ${state.profile.prenom}`}
        subtitle={`Journée du ${formatServiceDate(sDate)} · ${serviceHoursLabel()}`}
        actions={
          <>
            <ButtonLink href="/tache/nouvelle" variant="primary" icon={Plus}>Nouvelle tâche</ButtonLink>
            <ButtonLink href="/equipe" icon={CalendarDays}>Planning équipe</ButtonLink>
          </>
        }
      />
      <InstallHint dismissible />
      {outOfHours.length > 0 && (
        <div className="mb-4">
          <Alert tone="warn" title={`${outOfHours.length} tâche${outOfHours.length > 1 ? "s ont" : " a"} une heure hors des horaires (entre ${formatMinutes(serviceConfig().end)} et ${formatMinutes(serviceConfig().prep)})`}>
            <p>Les horaires sont {serviceHoursLabel()}. Corrige l&apos;heure (rien n&apos;est supprimé) :</p>
            <ul className="mt-1">
              {outOfHours.slice(0, 4).map((t) => (
                <li key={t.id}>
                  <Link href={`/tache/${t.id}`} className="inline-flex min-h-11 items-center text-accent-ink underline-offset-4 hover:underline">
                    {formatTime(t.time)} · {t.title}
                  </Link>
                </li>
              ))}
            </ul>
          </Alert>
        </div>
      )}
      <div className="mb-6">
        <FollowStats counts={counts} loading={!follow.rows} />
      </div>
      <div className="grid gap-8 md:grid-cols-2 md:items-start">
        <section aria-label="Mes tâches" className="min-w-0">
          <SectionTitle action={<Link href="/planning" className="inline-flex min-h-11 items-center text-small font-medium text-accent-ink underline-offset-4 hover:underline">Mon planning</Link>}>Mes tâches</SectionTitle>
          <MyTasks />
        </section>
        <section aria-label="Suivi du service" className="min-w-0">
          <SectionTitle action={<Link href={`/suivi?j=${day}`} className="inline-flex min-h-11 items-center text-small font-medium text-accent-ink underline-offset-4 hover:underline">Autres jours</Link>}>Suivi du service</SectionTitle>
          {state.tasks.length === 0 ? <EmptyTasks fab={false} /> : <ServiceFollow date={day} data={follow} hideSummary />}
        </section>
      </div>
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
    <ul ref={flipRef} className="space-y-2">
      {items.map((p, i) => {
        const late = live && !p.task.transferOnly && !p.task.noTime ? nowMs - p.at.getTime() : 0;
        return (
          <Fragment key={p.key}>
            {i === firstAfterMidnightOf(items) && (
              <li aria-hidden className="flex items-center gap-3 pt-2 text-caption text-subtle">
                <span className="h-px flex-1 bg-hairline" />Après minuit
                <span className="h-px flex-1 bg-hairline" />
              </li>
            )}
            {i === firstNoTimeOf(items) && (
              <li aria-hidden className="flex items-center gap-3 pt-2 text-caption text-subtle">
                <span className="h-px flex-1 bg-hairline" />Dans la journée
                <span className="h-px flex-1 bg-hairline" />
              </li>
            )}
            <TaskRow planned={p} index={i} done={!!state.done[p.key]} lateBy={late} onToggle={() => toggle(p)} takenBy={takenBy(p.key)} outcomeLabel={outcomeLabel(p.key)} />
          </Fragment>
        );
      })}
    </ul>
  );

  const detailsCls = "mt-4 rounded-card border border-hairline bg-surface p-4";
  const summaryCls = "min-h-11 cursor-pointer content-center text-small font-medium text-fg";

  if (over && closedTeam) {
    return (
      <>
        <StockEntry />
        <CoursesEntry />
        <Card as="section" aria-label="Service terminé">
          <p className="text-small text-muted">Journée du {formatServiceDate(closedDay)} · {TEAM_LABEL[closedTeam]}</p>
          <h2 className="mt-1 flex items-center gap-2 text-title font-semibold text-fg"><CheckCircle2 aria-hidden size={22} strokeWidth={1.5} className="text-ok" />Service terminé</h2>
          <p className="mt-1 text-small text-muted">
            {closure ? `Bilan enregistré à ${new Date(closure.closedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h")}` : "Bilan en cours d'enregistrement…"}
          </p>
          <p className="mt-3 text-body text-fg">
            <span className="tnum font-semibold text-ok">{summary.done}</span> faite{summary.done > 1 ? "s" : ""} · <span className={`tnum font-semibold ${summary.missed ? "text-danger" : ""}`}>{summary.missed}</span> non faite{summary.missed > 1 ? "s" : ""}
            {summary.other > 0 && <span className="text-muted"> · {summary.other} refusée{summary.other > 1 ? "s" : ""}, transmise{summary.other > 1 ? "s" : ""} ou abandonnée{summary.other > 1 ? "s" : ""}</span>}
          </p>
          {summary.missedTitles.length > 0 && (
            <p className="mt-1 text-small text-muted">Non faites : {summary.missedTitles.slice(0, 3).join(" · ")}{summary.missedTitles.length > 3 ? ` · +${summary.missedTitles.length - 3}` : ""}</p>
          )}
          <ButtonLink href={`/bilan?j=${dateKey(closedDay)}&e=${closedTeam}`} icon={ClipboardList} full className="mt-4">Voir le bilan</ButtonLink>
        </Card>
        <section aria-label="Mode repos" className="mt-4" role="status">
          <EmptyState icon={MoonStar} title="Mode repos" text={nextText ? "Tes tâches reviennent à ton prochain jour de travail." : "Remplis ton planning pour voir ton prochain jour de travail."}>
            {nextText && <p className="w-full text-body font-medium text-fg first-letter:uppercase">{nextText}</p>}
            <ButtonLink href="/planning" icon={CalendarDays}>Mon planning</ButtonLink>
          </EmptyState>
        </section>
        {afterNight && plan.length > 0 && (
          <details className={detailsCls}>
            <summary className={summaryCls}>Tes tâches de ce service ({plan.length})</summary>
            <div className="mt-3">{listOf(plan)}</div>
          </details>
        )}
        {closedPlan.length > 0 && (
          <details className={detailsCls}>
            <summary className={summaryCls}>Revoir les tâches du service ({closedPlan.length})</summary>
            <div className="mt-3">{listOf(closedPlan)}</div>
          </details>
        )}
      </>
    );
  }

  return (
    <>
      <StockEntry />
      <CoursesEntry />
      {planningEmpty && (
        <div className="mb-4">
          <Alert tone="warn" title="Remplis ton planning pour recevoir tes tâches" action={<Link href="/planning" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink hover:underline">Ouvrir</Link>}>
            Sans planning, aucune tâche ne t&apos;arrive.
          </Alert>
        </div>
      )}

      <Card as="section" aria-label="Progression" className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-small text-muted">Journée du {formatServiceDate(sDate)}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-small text-subtle">
              {live ? <Flame aria-hidden size={14} strokeWidth={1.5} className="text-accent-ink" /> : <Hourglass aria-hidden size={14} strokeWidth={1.5} />}
              {live ? `Service en cours · ${serviceHoursLabel()}` : `Le service démarre à ${shortHour(serviceConfig().open)}`}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ButtonLink href={`/bilan?j=${dateKey(sDate)}`} aria-label="Bilan du service" icon={ClipboardList}>Bilan</ButtonLink>
            <Link href="/planning" aria-label="Mon planning" className="flex min-h-11 items-center">
              {dp && dp !== "-" ? <TeamBadge plan={dp} /> : <span className="text-small font-medium text-accent-ink">Mon planning</span>}
            </Link>
          </div>
        </div>
        <div className="mt-4 flex items-end justify-between">
          <p className="tnum text-stat font-semibold text-fg">
            {doneCount}<span className="text-muted">/{mine.length}</span> <span className="text-body font-normal text-muted">faites</span>
          </p>
          {lateCount > 0 && (
            <span key={lateCount} className="badge-pulse inline-flex items-center gap-1 rounded-control border border-danger/30 bg-danger/10 px-2 py-0.5 text-caption font-medium text-danger">
              <Clock aria-hidden size={12} strokeWidth={1.5} />{lateCount} en retard
            </span>
          )}
        </div>
        <div className="mt-3">
          <Progress value={percent} label={`${doneCount} tâches faites sur ${mine.length}`} />
        </div>
        {mine.length > 0 && doneCount === mine.length && <p className="mt-3 text-small font-medium text-ok">Service bouclé, bien joué.</p>}
      </Card>

      {plan.length === 0 ? (
        <EmptyState icon={dp === "R" ? Moon : ClipboardList} title={dp === "R" ? "Tu es de repos aujourd'hui" : "Aucune tâche pour l'instant"} text={dp === "R" ? "Aucune tâche pour l'instant. Repose-toi ou vérifie ton planning." : "Repose-toi ou vérifie ton planning."}>
          {nextText && dp === "R" && <p className="w-full text-body text-muted">Prochain jour de travail : <span className="font-medium text-fg">{nextText}</span></p>}
          <ButtonLink href="/planning" icon={CalendarDays}>Mon planning</ButtonLink>
        </EmptyState>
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
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;
  return (
    <div className="max-w-[720px]">
      <PageHeader title={`Bonjour ${state.profile.prenom}`} subtitle={`Journée du ${formatServiceDate(serviceDate(new Date(nowMs)))} · ${serviceHoursLabel()}`} />
      <InstallHint dismissible />
      <MyTasks />
    </div>
  );
}

export default function TodayPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  return state.profile.role === "responsable" ? <ManagerHome /> : <CashierToday />;
}
