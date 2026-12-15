import { formatTime, sortKey, type ServiceConfig } from "./service";
import type { Task } from "./types";

export type NotificationContent = { title: string; body: string };

/** Texte du push, identique pour l'aperçu, le test, les rappels dans l'app et les vrais push du serveur. */
export function buildNotification(task: Task, serviceLabel?: string): NotificationContent {
  const lead = task.remind === 0 ? "c'est l'heure !" : `dans ${task.remind} min, prépare-toi !`;
  const where = serviceLabel ? ` · ${serviceLabel}` : "";
  return { title: `⏰ ${task.title}`, body: `${formatTime(task.time)} · ${task.category}${where} — ${lead}` };
}

/** Texte d'un rappel précis d'une série (`ext` = minutes étendues du créneau). */
export function buildSlotNotification(task: Task, ext: number, svc?: ServiceConfig): NotificationContent {
  if (task.noTime) return { title: `⏰ ${task.title}`, body: `À faire dans la journée · ${task.category} — touche pour l'ouvrir.` };
  const diff = sortKey(task.time, svc) - ext; // > 0 : avant l'heure, 0 : à l'heure, < 0 : après
  const lead = diff > 0 ? `dans ${diff} min, prépare-toi !` : diff === 0 ? "c'est l'heure !" : `toujours à faire (depuis ${-diff} min) !`;
  return { title: `⏰ ${task.title}`, body: `${formatTime(task.time)} · ${task.category} — ${lead}` };
}

/** Adresse de la page d'une tâche pour une journée de service : ce que la notification ouvre. */
export const taskUrl = (taskId: string, serviceDate: string) => `/taches/${taskId}?j=${serviceDate}`;

/** Relance : personne n'a réagi au rappel précédent. */
export function buildRelanceNotification(title: string): NotificationContent {
  return { title: `🔔 Rappel : ${title}`, body: "Touche pour ouvrir la tâche." };
}

/** Rappel reporté (« Reporter de 10 min ») qui revient. */
export function buildPostponedNotification(title: string): NotificationContent {
  return { title: `⏱️ C'est reparti : ${title}`, body: "Tu avais reporté cette tâche. Touche pour l'ouvrir." };
}

/** Un collègue s'occupe de la tâche : plus besoin de t'en occuper. */
export function buildClaimNotification(claimerPrenom: string, title: string): NotificationContent {
  return { title: `🙌 ${claimerPrenom} s'en occupe : ${title}`, body: "Tu n'as plus rien à faire pour celle-ci." };
}

const plural = (n: number, one: string, many = `${one}s`) => (n > 1 ? many : one);

/** Adresse du bilan d'une journée de service (et de mon équipe, si on la connaît). */
export const bilanUrl = (serviceDate: string, team?: string) => `/bilan?j=${serviceDate}${team ? `&e=${team}` : ""}`;

/** Bilan de fin de service : combien de tâches restent. */
export function buildBilanNotification(remaining: number, reminder = false): NotificationContent {
  const n = `${remaining} ${plural(remaining, "tâche")} non ${plural(remaining, "faite")}`;
  return reminder
    ? { title: "📋 Bilan du service", body: `Il te reste ${n}. Dernier rappel : touche pour faire le bilan.` }
    : { title: `📋 Il te reste ${n}`, body: "Touche pour faire le bilan du service." };
}

/** Quelqu'un a refusé une tâche (un caissier prévient le responsable) ou ma transmission. */
export function buildDeclinedNotification(who: string | null, title: string, reason?: string | null): NotificationContent {
  return { title: `${who ?? "La prochaine équipe"} a refusé : ${title}`, body: reason || "Touche pour voir." };
}

/** Un collègue m'a transmis une tâche (à accepter ou refuser). */
export function buildTransferNotification(who: string, title: string, message?: string | null): NotificationContent {
  return { title: `${who} t'a transmis : ${title}`, body: message || "Touche pour accepter ou refuser." };
}

/** Ma transmission est restée sans réponse. */
export function buildTransferExpiredNotification(who: string | null, title: string): NotificationContent {
  return { title: `Pas de réponse : ${title}`, body: `${who ?? "Personne"} n'a pas répondu. La tâche te revient.` };
}

/** La tâche transmise et acceptée : c'est le début de mon équipe. */
export function buildTransferStartNotification(who: string | null, title: string): NotificationContent {
  return { title: `📥 À toi : ${title}`, body: who ? `Transmise par ${who}.` : "Tâche transmise." };
}

/** Le responsable : un caissier a changé son planning pour aujourd'hui ou demain (`detail` = « Demain (28/11) : Soir → Repos »). */
export function buildPlanningNotification(who: string, detail?: string | null): NotificationContent {
  return { title: `📅 ${who} a changé son planning`, body: detail || "Touche pour voir le planning de l'équipe." };
}

/** Le responsable : quelqu'un a terminé les courses (`detail` = « Salamarket : 12 achetés, 3 manquants »). */
export function buildCoursesNotification(who: string, detail?: string | null): NotificationContent {
  return { title: `🛒 ${who} a terminé les courses`, body: detail || "Touche pour voir le compte rendu." };
}
export const coursesUrl = "/courses/comptes-rendus";

/** Adresse du suivi du service (responsable) pour une journée. */
export const suiviUrl = (serviceDate?: string) => (serviceDate ? `/suivi?j=${serviceDate}` : "/suivi");

/** Le responsable : résumé de fin d'équipe — tâches non faites par caissier (« Léa : 2 · Tom : 1 »). */
export function buildManagerSummaryNotification(team: "jour" | "soir", total: number, lines: { prenom: string; count: number }[]): NotificationContent {
  const label = team === "jour" ? "équipe Jour" : "équipe Soir";
  return {
    title: `📋 Fin de l'${label} : ${total} ${plural(total, "tâche")} non ${plural(total, "faite")}`,
    body: lines.map((l) => `${l.prenom} : ${l.count}`).join(" · ") || "Touche pour ouvrir le suivi.",
  };
}
