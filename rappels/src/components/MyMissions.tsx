"use client";

import Link from "next/link";
import { missionAppliesOn, missionScheduleLabel, missionSlots, missionUrl, nextMissionSlot, teamOfPlan } from "@/lib/missions";
import { dateKey, dayPlanFor, formatServiceDate, serviceDate , serviceConfig } from "@/lib/service";
import { useAppState, useNowMs } from "@/lib/store";
import { useMissions } from "@/lib/use-missions";

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h");

/**
 * « Mes missions du jour » : lecture seule, sous les tâches. Une mission ne se coche pas : ni case, ni statut, ni « Fait ».
 * On y lit le titre, les horaires (ou la fréquence) des rappels et le prochain rappel. Un jour de repos : rien du tout.
 */
export function MyMissions() {
  const state = useAppState();
  const nowMs = useNowMs();
  const { missions, failed } = useMissions();
  if (!state || nowMs === null) return null;

  const sDate = serviceDate(new Date(nowMs));
  const planning = { week: state.settings.schedule, days: state.planDays };
  const team = teamOfPlan(dayPlanFor(planning, sDate));
  if (!team) return null; // repos ou planning vide : aucune mission

  const today = (missions ?? [])
    .filter((m) => missionAppliesOn(m, sDate, team))
    .map((m) => ({ m, slots: missionSlots(m, sDate, team, state.settings.handover) }))
    .filter((x) => x.slots.length > 0);

  return (
    <section aria-label="Mes missions du jour" className="mt-8">
      <div className="mb-3">
        <h2 className="h-street text-2xl">Mes missions du jour</h2>
        <p className="text-[13px] font-semibold text-mute">Des rappels, rien à cocher · {formatServiceDate(sDate)}</p>
      </div>
      {missions === null ? (
        <p className="rounded-3xl bg-white p-4 text-sm font-semibold text-mute shadow-card" role="status">
          {failed ? "Missions indisponibles hors ligne." : "Chargement…"}
        </p>
      ) : today.length === 0 ? (
        <div className="rounded-3xl bg-white p-5 text-center shadow-card" role="status">
          <p className="text-[15px] font-extrabold">Aucune mission aujourd&apos;hui.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {today.map(({ m, slots }, i) => {
            const next = nextMissionSlot(slots, nowMs);
            return (
              <li key={m.id} style={i < 8 ? ({ "--i": i } as React.CSSProperties) : undefined} className={i < 8 ? "anim-item" : undefined}>
                <Link href={missionUrl(m.id, dateKey(sDate))} className="block rounded-3xl bg-white p-4 shadow-card">
                  <p className="text-[17px] font-bold leading-snug">🔔 {m.title}</p>
                  <p className="mt-0.5 text-[13px] font-medium text-mute">{missionScheduleLabel(m)}</p>
                  {m.description && <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-ink/70">{m.description}</p>}
                  <p className={`mt-2 text-sm font-extrabold ${next ? "text-pink-deep" : "text-mute"}`}>
                    {next ? `Prochain rappel : ${hhmm(next.at.getTime())}` : "Plus de rappel aujourd'hui"}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
