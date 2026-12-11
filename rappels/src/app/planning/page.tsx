"use client";

import Link from "next/link";
import { CalendarDays, Undo2 } from "lucide-react";
import { PlanChoice } from "@/components/planning/PlanChoice";
import { PLAN_WORD } from "@/components/planning/planStyle";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Badge, ButtonLink, Button, Card, CardHeader, PageHeader } from "@/components/ui";
import { addDays, dateKey, DAY_LONG, formatServiceDate, serviceDate, weekdayIndex, type DayPlan, type PlanLetter, formatMinutes, serviceConfig } from "@/lib/service";
import { updateState, useAppState, useNowMs } from "@/lib/store";

/**
 * « Mon planning » (caissier) : chacun remplit LE SIEN. Les tâches arrivent d'après ce planning (Jour, Soir, Repos).
 * - « Ma semaine type » se répète chaque semaine ;
 * - « Cas particulier » change UN jour précis d'UNE semaine précise (les jours passés ne se modifient plus).
 * Les changements s'appliquent tout de suite ; le responsable est prévenu pour aujourd'hui et demain.
 */
function MyPlanning() {
  const state = useAppState();
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;

  const week = state.settings.schedule && state.settings.schedule.length === 7 ? state.settings.schedule : "-------";
  const today = serviceDate(new Date(nowMs));
  const next14 = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const unfilled = week === "-------" && Object.keys(state.planDays).length === 0;

  const setWeek = (day: number, value: PlanLetter) =>
    void updateState((s) => {
      const base = s.settings.schedule && s.settings.schedule.length === 7 ? s.settings.schedule : "-------";
      const cur = base[day];
      const next = base.slice(0, day) + (cur === value ? "-" : value) + base.slice(day + 1); // retoucher la lettre choisie l'enlève
      return { ...s, settings: { ...s.settings, schedule: next === "-------" ? null : next } };
    });

  const setDay = (date: string, dow: number, value: PlanLetter | null) =>
    void updateState((s) => {
      const w = s.settings.schedule && s.settings.schedule.length === 7 ? s.settings.schedule[dow] : "-";
      const planDays = { ...s.planDays };
      if (value === null || value === w) delete planDays[date]; // identique à la semaine type : plus d'exception
      else planDays[date] = value;
      return { ...s, planDays };
    });

  return (
    <>
      <PageHeader
        title="Mon planning"
        subtitle="Tes tâches arrivent d'après ton planning : équipe Jour ou Soir. Repos ou planning vide : rien."
        actions={<ButtonLink href="/semaine" variant="secondary" icon={CalendarDays}>Voir ma semaine</ButtonLink>}
      />
      {unfilled && (
        <div className="mb-4">
          <Alert tone="warn">Remplis ton planning pour recevoir tes tâches.</Alert>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card as="section" aria-label="Ma semaine type">
          <CardHeader title="Ma semaine type" subtitle="Se répète chaque semaine. Touche une case choisie pour l'enlever." />
          <ul className="divide-y divide-hairline">
            {DAY_LONG.map((name, day) => (
              <li key={name} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 md:flex-row md:items-center md:justify-between">
                <p className="text-body font-medium capitalize text-fg md:w-28">{name}</p>
                <div className="md:w-72">
                  <PlanChoice value={week[day] === "-" ? null : (week[day] as DayPlan)} onPick={(v) => setWeek(day, v)} label={`Équipe du ${name}`} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card as="section" aria-label="Cas particuliers">
          <CardHeader title="Un jour qui change" subtitle="Pour un jour précis seulement (les deux prochaines semaines). Les jours passés ne se modifient plus." />
          <ul className="space-y-3">
            {next14.map((d) => {
              const key = dateKey(d);
              const dow = weekdayIndex(d);
              const exception = state.planDays[key];
              const base = week[dow] === "-" ? null : (week[dow] as PlanLetter);
              const value = exception ?? base;
              return (
                <li key={key} className={`rounded-control border p-3 ${exception ? "border-accent bg-accent-soft" : "border-hairline bg-surface-2"}`}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body font-medium text-fg first-letter:uppercase">{key === dateKey(today) ? "Aujourd'hui · " : ""}{formatServiceDate(d)}</span>
                    <Badge tone={exception ? "accent" : "neutral"}>{exception ? `Ce jour : ${PLAN_WORD[exception]}` : value ? `Semaine type : ${PLAN_WORD[value]}` : "Pas rempli"}</Badge>
                  </div>
                  <PlanChoice value={value} onPick={(v) => setDay(key, dow, v)} label={`Équipe du ${formatServiceDate(d)}`} />
                  {exception && (
                    <Button variant="ghost" icon={Undo2} onClick={() => setDay(key, dow, null)} className="mt-2">Reprendre ma semaine type</Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <p className="mt-6 text-center text-caption text-subtle">
        Le responsable voit ton planning et est prévenu si tu changes aujourd&apos;hui ou demain. La relève ({formatMinutes(serviceConfig().handover)}) est choisie par le responsable.{" "}
        <Link href="/" className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-4">Retour</Link>
      </p>
    </>
  );
}

export default function PlanningPage() {
  return <MyPlanning />;
}
