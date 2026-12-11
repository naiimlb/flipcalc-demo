"use client";

import { useState } from "react";
import { EmptyTasks } from "@/components/EmptyTasks";
import { NotificationCard } from "@/components/NotificationCard";
import { Skeleton } from "@/components/Skeleton";
import { TestNotification } from "@/components/TestNotification";
import { PageHeader, Select } from "@/components/ui";
import { buildNotification } from "@/lib/notify";
import { formatServiceDate, formatTime, reminderAt, serviceDate, timeLabel, visiblePlan } from "@/lib/service";
import { planningOf, useAppState, useNowMs } from "@/lib/store";

export default function PreviewPage() {
  const state = useAppState();
  const nowMs = useNowMs();
  const [chosen, setChosen] = useState<string | null>(null);
  if (!state || nowMs === null) return <Skeleton />;

  if (state.tasks.length === 0) {
    return (
      <div className="max-w-[720px]">
        <PageHeader title="Aperçu des notifications" />
        <EmptyTasks />
      </div>
    );
  }

  const sDate = serviceDate(new Date(nowMs));
  const plan = visiblePlan(state.tasks, sDate, planningOf(state));
  // Par défaut : la prochaine tâche à venir, sinon la première du service.
  const next = plan.find((p) => reminderAt(p).getTime() >= nowMs) ?? plan[0];
  const task = state.tasks.find((t) => t.id === chosen) ?? next?.task ?? state.tasks[0];

  const content = task ? buildNotification(task, formatServiceDate(sDate)) : null;
  const when = task ? (task.noTime ? "Dans la journée" : formatTime(task.time).replace("h", ":")) : "";

  return (
    <div className="max-w-[720px]">
      <PageHeader title="Aperçu des notifications" subtitle="Voilà ce que tu recevras sur ton téléphone. Choisis une tâche pour voir son rappel." />

      <label htmlFor="task" className="mb-1.5 block text-small font-medium text-fg">Tâche</label>
      <Select id="task" value={task?.id ?? ""} onChange={(e) => setChosen(e.target.value)} className="mb-6">
        {state.tasks.map((t) => (
          <option key={t.id} value={t.id}>
            {timeLabel(t)} · {t.title}
          </option>
        ))}
      </Select>

      {/* Faux écran verrouillé : un fond sobre, sans dégradé */}
      <div className="mb-6 rounded-dialog border border-hairline bg-surface-2 p-5">
        <p className="mt-2 text-center text-small text-muted">Écran verrouillé</p>
        <p className="tnum text-center text-[64px] font-light leading-tight text-fg">{when || "11:00"}</p>
        <div className="mb-2 mt-6">
          {content ? (
            <NotificationCard title={content.title} body={content.body} />
          ) : (
            <p className="text-center text-body text-muted">Aucune tâche pour l&apos;instant.</p>
          )}
        </div>
      </div>

      <TestNotification task={task} />
    </div>
  );
}
