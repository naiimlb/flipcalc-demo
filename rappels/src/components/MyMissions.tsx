"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { Card, SectionTitle } from "@/components/ui";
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
      <SectionTitle>Mes missions du jour</SectionTitle>
      <p className="-mt-2 mb-3 text-small text-muted">Des rappels, rien à cocher · {formatServiceDate(sDate)}</p>
      {missions === null ? (
        <Card role="status" className="text-small text-muted">
          {failed ? "Missions indisponibles hors ligne." : "Chargement…"}
        </Card>
      ) : today.length === 0 ? (
        <Card role="status" className="text-small text-muted">Aucune mission aujourd&apos;hui.</Card>
      ) : (
        <ul className="space-y-2">
          {today.map(({ m, slots }, i) => {
            const next = nextMissionSlot(slots, nowMs);
            return (
              <li key={m.id} style={i < 8 ? ({ "--i": i } as React.CSSProperties) : undefined} className={i < 8 ? "anim-item" : undefined}>
                <Link href={missionUrl(m.id, dateKey(sDate))} className="block rounded-card border border-hairline bg-surface p-4 transition-colors hover:bg-surface-2">
                  <p className="flex items-center gap-2 text-body font-medium text-fg"><Bell aria-hidden size={16} strokeWidth={1.5} className="shrink-0 text-muted" />{m.title}</p>
                  <p className="mt-0.5 text-small text-muted">{missionScheduleLabel(m)}</p>
                  {m.description && <p className="mt-1 line-clamp-2 text-small text-muted">{m.description}</p>}
                  <p className={`mt-2 text-small font-medium ${next ? "text-accent-ink" : "text-subtle"}`}>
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
