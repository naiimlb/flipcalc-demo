"use client";

import Link from "next/link";
import { Check, Moon } from "lucide-react";
import { EmptyTasks } from "@/components/EmptyTasks";
import { Skeleton } from "@/components/Skeleton";
import { TeamBadge } from "@/components/TeamBadge";
import { BackLink, Badge, CategoryIcon, Card, Icon, PageHeader } from "@/components/ui";
import { addDays, dayPlanFor, DAY_LONG, DAY_SHORT, serviceDate, timeLabel, visiblePlan, weekdayIndex, serviceHoursLabel } from "@/lib/service";
import { planningOf, useAppState, useNowMs } from "@/lib/store";

function Week() {
  const state = useAppState();
  const nowMs = useNowMs();
  if (!state || nowMs === null) return <Skeleton />;

  if (state.tasks.length === 0) {
    return (
      <>
        <PageHeader title="Ma semaine" />
        <EmptyTasks />
      </>
    );
  }

  const current = serviceDate(new Date(nowMs));
  const monday = addDays(current, -weekdayIndex(current));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

  return (
    <>
      <div className="mb-3"><BackLink href="/planning" label="Mon planning" /></div>
      <PageHeader
        title="Ma semaine"
        subtitle={`Chaque jour = une journée de service (${serviceHoursLabel()}). Les tâches d'après minuit sont rangées dans la journée de la veille.`}
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {days.map((d) => {
          const isToday = d.getTime() === current.getTime();
          const plan = visiblePlan(state.tasks, d, planningOf(state));
          const dp = dayPlanFor(planningOf(state), d);
          return (
            <Card key={d.getTime()} as="section" aria-label={DAY_LONG[weekdayIndex(d)]} className={isToday ? "!border-accent" : ""}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="text-heading font-semibold text-fg">
                  {DAY_SHORT[weekdayIndex(d)]} <span className="tnum text-accent-ink">{d.getUTCDate()}</span>
                </h2>
                <TeamBadge plan={dp} />
                <span className="ml-auto">
                  {isToday ? <Badge tone="accent">Aujourd&apos;hui</Badge> : <span className="text-small text-muted">{plan.length} tâche{plan.length > 1 ? "s" : ""}</span>}
                </span>
              </div>
              {plan.length === 0 ? (
                <p className="py-1 text-small text-muted">{dp === "R" ? "Repos" : "Rien de prévu."}</p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {plan.map((p) => {
                    const done = isToday && state.done[p.key];
                    return (
                      <li key={p.key}>
                        <Link href={`/tache/${p.task.id}`} className="flex min-h-11 items-center gap-3 py-2">
                          <span className={`tnum w-14 shrink-0 text-body font-medium ${done ? "text-subtle" : "text-accent-ink"}`}>{timeLabel(p.task)}</span>
                          <span className={`min-w-0 flex-1 text-body ${done ? "text-subtle line-through" : "text-fg"}`}>{p.task.title}</span>
                          {p.afterMidnight && <Icon icon={Moon} size={16} className="text-subtle" />}
                          {p.afterMidnight && <span className="sr-only">après minuit</span>}
                          {done ? <Icon icon={Check} className="text-ok" /> : <CategoryIcon category={p.task.category} className="text-subtle" />}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}

export default function WeekPage() {
  return <Week />;
}
