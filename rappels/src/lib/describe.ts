import { DAY_LONG, formatServiceDate, formatTime, parseDateKey, TEAM_LABEL } from "./service";
import type { Task } from "./types";

const every = (min: number) => (min > 60 && min % 60 === 0 ? `toutes les ${min / 60} h` : min === 60 ? "toutes les heures" : `toutes les ${min} min`);

/** « Tous les jours », « Chaque lundi et jeudi », « Le jeudi 26 novembre ». */
export function whenText(t: Pick<Task, "days" | "date">): string {
  if (t.date) return `Le ${formatServiceDate(parseDateKey(t.date))}`;
  const days = [...t.days].sort((a, b) => a - b);
  if (days.length === 7) return "Tous les jours";
  if (days.length === 0) return "Aucun jour choisi";
  const names = days.map((d) => DAY_LONG[d]!);
  return `Chaque ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`}`;
}

/** Pour qui : « équipe Soir », « les deux équipes », « Léa (quand elle est d'équipe Soir) ». */
export function whoText(t: Pick<Task, "team">, targetPrenom?: string): string {
  const team = t.team === "both" ? "les deux équipes" : TEAM_LABEL[t.team].toLowerCase();
  return targetPrenom ? `pour ${targetPrenom}, ${t.team === "both" ? "quel que soit son service" : `les jours où son planning indique ${team}`}` : team;
}

/**
 * Résumé clair de la tâche pour le responsable, qui change en direct dans le formulaire :
 * « Tous les jours, équipe soir, à 22h30. Rappel toutes les 30 min jusqu'à ce que ce soit fait. »
 * Sans heure : « Aujourd'hui, sans heure précise, équipe Soir. Rappel toutes les 30 min jusqu'à ce que ce soit fait. »
 * `today` (« AAAA-MM-JJ ») : une tâche prévue ce jour-là se dit « Aujourd'hui ».
 */
export function describeTask(
  t: Pick<Task, "days" | "date" | "team" | "time" | "noTime" | "remindFrom" | "remind" | "repeatEvery" | "endTime" | "maxReminders" | "untilDone" | "shareMode">,
  targetPrenom?: string,
  today?: string,
): string {
  const when = today && t.date === today ? "Aujourd'hui" : whenText(t);
  const head = t.noTime ? `${when}, sans heure précise, ${whoText(t, targetPrenom)}.` : `${when}, ${whoText(t, targetPrenom)}, à ${formatTime(t.time)}.`;
  const max = t.maxReminders ? `${t.maxReminders} rappel${t.maxReminders > 1 ? "s" : ""} au maximum` : "";
  let freq: string;
  if (t.repeatEvery) {
    const stop = t.untilDone ? "jusqu'à ce que ce soit fait" : t.endTime ? `jusqu'à ${formatTime(t.endTime)}` : "jusqu'à la fin du service";
    const notes = [t.untilDone && t.endTime ? `au plus tard ${formatTime(t.endTime)}` : "", max].filter(Boolean).join(", ");
    const from = t.noTime && t.remindFrom ? ` à partir de ${formatTime(t.remindFrom)}` : "";
    freq = `Rappel ${every(t.repeatEvery)}${from} ${stop}${notes ? ` (${notes})` : ""}.`;
  } else if (t.noTime) {
    freq = t.remindFrom ? `Un seul rappel, à ${formatTime(t.remindFrom)}.` : "Un seul rappel, au début du service.";
  } else {
    freq = t.remind > 0 ? `Un seul rappel, ${t.remind} min avant.` : "Un seul rappel, à l'heure.";
  }
  const mode = !targetPrenom && t.shareMode === "one" ? " Un seul s'en occupe : dès que l'un la prend, les autres sont prévenus." : !targetPrenom && t.team !== "both" ? " Chacun la fait." : "";
  return `${head} ${freq}${mode}`;
}
