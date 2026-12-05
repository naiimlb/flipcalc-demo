"use client";

import Link from "next/link";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
import { addDays, dateKey, DAY_LONG, formatServiceDate, serviceDate, weekdayIndex, type DayPlan, type PlanLetter, formatMinutes, serviceConfig } from "@/lib/service";
import { updateState, useAppState, useNowMs } from "@/lib/store";

const CHOICES: { value: PlanLetter; label: string }[] = [
  { value: "J", label: "☀️ Jour" },
  { value: "S", label: "🌙 Soir" },
  { value: "R", label: "😴 Repos" },
];
const WORD: Record<PlanLetter, string> = { J: "Jour", S: "Soir", R: "Repos" };

function PlanButtons({ value, onPick, label }: { value: DayPlan | null; onPick: (v: PlanLetter) => void; label: string }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={label}>
      {CHOICES.map((c) => {
        const on = value === c.value;
        return (
          <button key={c.value} type="button" aria-pressed={on} onClick={() => onPick(c.value)} className={`min-h-12 rounded-2xl border-2 px-1 text-sm font-bold ${on ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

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
      <Header title="Mon planning" />
      <Link href="/semaine" className="-mt-2 mb-4 flex min-h-12 items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">🗓️ Voir ma semaine</Link>
      {unfilled && (
        <p role="status" className="mb-4 rounded-2xl bg-pink-soft p-3 text-[15px] font-extrabold text-pink-deep">
          Remplis ton planning pour recevoir tes tâches.
        </p>
      )}
      <p className="-mt-2 mb-4 text-sm font-medium text-mute">
        Tes tâches arrivent d&apos;après ton planning : équipe Jour ou Soir. Repos ou planning vide : rien.
      </p>

      <section aria-label="Ma semaine type" className="mb-8">
        <h2 className="h-street text-xl">Ma semaine type</h2>
        <p className="mb-3 text-[13px] text-mute">Se répète chaque semaine. Touche une case choisie pour l&apos;enlever.</p>
        <ul className="space-y-3">
          {DAY_LONG.map((name, day) => (
            <li key={name} className="rounded-3xl bg-white p-3 shadow-card">
              <p className="mb-2 text-lg font-extrabold capitalize">{name}</p>
              <PlanButtons value={week[day] === "-" ? null : (week[day] as DayPlan)} onPick={(v) => setWeek(day, v)} label={`Équipe du ${name}`} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Cas particuliers">
        <h2 className="h-street text-xl">Un jour qui change</h2>
        <p className="mb-3 text-[13px] text-mute">Pour un jour précis seulement (les deux prochaines semaines). Les jours passés ne se modifient plus.</p>
        <ul className="space-y-3">
          {next14.map((d) => {
            const key = dateKey(d);
            const dow = weekdayIndex(d);
            const exception = state.planDays[key];
            const base = week[dow] === "-" ? null : (week[dow] as PlanLetter);
            const value = exception ?? base;
            return (
              <li key={key} className={`rounded-3xl p-3 shadow-card ${exception ? "border-2 border-pink bg-white" : "bg-white"}`}>
                <p className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[15px] font-extrabold first-letter:uppercase">{key === dateKey(today) ? "Aujourd'hui · " : ""}{formatServiceDate(d)}</span>
                  <span className="text-xs font-bold text-mute">{exception ? `Ce jour : ${WORD[exception]}` : value ? `Semaine type : ${WORD[value]}` : "Pas rempli"}</span>
                </p>
                <PlanButtons value={value} onPick={(v) => setDay(key, dow, v)} label={`Équipe du ${formatServiceDate(d)}`} />
                {exception && (
                  <button type="button" onClick={() => setDay(key, dow, null)} className="mt-2 min-h-11 rounded-full px-3 text-sm font-bold text-pink-deep underline">↩️ Reprendre ma semaine type</button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <p className="mt-6 text-center text-xs text-mute">
        Le responsable voit ton planning et est prévenu si tu changes aujourd&apos;hui ou demain. La relève ({formatMinutes(serviceConfig().handover)}) est choisie par le responsable.{" "}
        <Link href="/" className="font-bold text-pink-deep underline">Retour</Link>
      </p>
    </>
  );
}

export default function PlanningPage() {
  return (
      <MyPlanning />
  );
}
