import { isMine, type AppState, type Task } from "./types";

// Compare deux états de l'app et dit ce qu'il faut écrire dans la base (pur, testable).
export type SyncOps = {
  taskInserts: Task[];
  taskUpdates: Task[];
  taskDeletes: string[];
  doneAdds: string[];
  doneRemoves: string[];
  settingsChanged: boolean;
  handoverChanged: boolean;
  /** Mon planning : exceptions à enregistrer / retirer (jours précis). */
  planUpserts: { date: string; team: string }[];
  planDeletes: string[];
  profileChanged: boolean;
};

const sig = (t: Task) => JSON.stringify([t.title, t.category, t.time, t.days, t.date ?? null, t.team, t.remind, t.repeatEvery ?? null, t.endTime ?? null, t.untilDone, t.paused, t.note ?? null, t.shareMode ?? "each", t.targetUser ?? null, t.noTime ?? false, t.remindFrom ?? null, t.maxReminders ?? null]);

export function diffState(prev: AppState, next: AppState): SyncOps {
  // Seul le RESPONSABLE écrit des tâches (la base le refuse aussi à tout autre) : pour un caissier, elles sont en lecture seule.
  const uid = prev.profile.id;
  const manager = prev.profile.role === "responsable";
  const before = new Map(manager ? prev.tasks.filter((t) => isMine(t, uid)).map((t) => [t.id, t]) : []);
  const after = new Map(manager ? next.tasks.filter((t) => isMine(t, uid)).map((t) => [t.id, t]) : []);
  const planUpserts = Object.entries(next.planDays).filter(([d, team]) => prev.planDays[d] !== team).map(([date, team]) => ({ date, team }));
  const planDeletes = Object.keys(prev.planDays).filter((d) => !(d in next.planDays));
  return {
    taskInserts: [...after.values()].filter((t) => !before.has(t.id)),
    taskUpdates: [...after.values()].filter((t) => {
      const old = before.get(t.id);
      return old !== undefined && sig(old) !== sig(t);
    }),
    taskDeletes: [...before.values()].filter((t) => !after.has(t.id)).map((t) => t.id),
    doneAdds: Object.keys(next.done).filter((k) => !prev.done[k]),
    doneRemoves: Object.keys(prev.done).filter((k) => !next.done[k]),
    settingsChanged: prev.settings.defaultRemind !== next.settings.defaultRemind || prev.settings.notify !== next.settings.notify ||
      prev.settings.bilanLead !== next.settings.bilanLead ||
      prev.settings.managerNotify !== next.settings.managerNotify ||
      prev.settings.schedule !== next.settings.schedule,
    handoverChanged: manager && prev.settings.handover !== next.settings.handover,
    planUpserts,
    planDeletes,
    profileChanged: prev.profile.prenom !== next.profile.prenom,
  };
}

export const isEmptyOps = (o: SyncOps) =>
  !o.taskInserts.length && !o.taskUpdates.length && !o.taskDeletes.length && !o.doneAdds.length && !o.doneRemoves.length && !o.settingsChanged && !o.handoverChanged && !o.planUpserts.length && !o.planDeletes.length && !o.profileChanged;
