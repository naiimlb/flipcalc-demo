"use client";

import { doneKey } from "./db-map";
import { occAct } from "./sharing";
import { getState, refreshStore, updateState } from "./store";
import { showToast } from "./toast";
import type { Task } from "./types";

/**
 * Coche ou décoche une tâche pour une journée de service. Une tâche reçue passe d'abord par la base (qui garantit
 * qu'une seule personne la prend en mode « un seul s'en occupe ») et arrête aussi les relances.
 * Renvoie false si un collègue s'en occupe déjà.
 */
export async function setTaskDone(task: Task, date: string, makeDone: boolean): Promise<boolean> {
  const key = doneKey(task.id, date);
  // Un caissier passe TOUJOURS par la base pour cocher (historique, « un seul s'en occupe », arrêt des relances).
  if (makeDone && task.ownerId !== undefined && task.ownerId !== getState()?.profile.id) {
    const r = await occAct(task.id, date, "done");
    if (!r.ok) {
      if ("takenBy" in r) {
        showToast(`🙌 ${r.takenBy} s'en occupe déjà`, "Tu n'as plus rien à faire pour cette tâche.");
        void refreshStore(true);
        return false;
      }
      // Réseau coupé : sauf « un seul s'en occupe » (il faut le serveur pour départager), on coche tout de suite
      // et l'enregistrement est mis en file d'attente puis rejoué tout seul.
      if (!(r.network && task.shareMode !== "one")) {
        showToast(r.title, r.network ? "Pas de réseau : impossible de prendre cette tâche pour l'instant." : r.body);
        void refreshStore(true);
        return false;
      }
    }
  }
  await updateState((s) => {
    const done = { ...s.done };
    if (makeDone) done[key] = true;
    else delete done[key];
    return { ...s, done };
  });
  return true;
}

/** « Refuser » : je ne ferai pas cette tâche aujourd'hui (motif facultatif). Notifie qui me l'a envoyée. */
export async function declineTask(task: Task, date: string, reason: string): Promise<boolean> {
  const r = await occAct(task.id, date, "decline", 10, reason);
  if (!r.ok) {
    if ("takenBy" in r) return false;
    showToast(r.title, r.body);
    return false;
  }
  await refreshStore(true);
  return true;
}

/** « Laisser tomber » : la tâche est abandonnée pour cette journée (gardée dans l'historique). */
export async function abandonTask(task: Task, date: string): Promise<boolean> {
  const r = await occAct(task.id, date, "abandon");
  if (!r.ok) {
    if ("takenBy" in r) return false;
    showToast(r.title, r.body);
    return false;
  }
  return true;
}
