// Planificateur des rappels (côté serveur) : appelé chaque minute, envoie les rappels dus par Web Push,
// les relances quand personne n'a réagi, les tâches reportées, les refus, transmissions et changements de planning,
// et le résumé de fin d'équipe du responsable.
// Pur et testable : la base et l'envoi sont injectés (voir tests/push-tick.test.ts).
import { bilanAt, pendingTasks } from "@/lib/bilan";
import {
  bilanUrl,
  buildBilanNotification,
  buildClaimNotification,
  buildDeclinedNotification,
  buildPostponedNotification,
  buildRelanceNotification,
  buildManagerSummaryNotification,
  buildPlanningNotification,
  buildCoursesNotification,
  coursesUrl,
  suiviUrl,
  buildSlotNotification,
  buildTransferExpiredNotification,
  buildTransferNotification,
  buildTransferStartNotification,
  taskUrl,
} from "@/lib/notification-text";
import { buildMissionNotification, missionSlots, missionUrl, type Mission } from "@/lib/missions";
import { DEFAULT_SERVICE, addDays, dateKey, myTeam, notificationSlots, parseDateKey, serviceDate, teamEndAt, visiblePlan, type PlanLetter, type Planning, type ServiceConfig, type Team } from "@/lib/service";
import type { Task } from "@/lib/types";

export type PushSub = { endpoint: string; p256dh: string; auth: string };
export type Target = {
  userId: string;
  /** Semaine type (7 lettres) ; sans elle ni exception, la personne ne reçoit AUCUNE tâche. */
  schedule: string | null;
  /** Exceptions de planning : « AAAA-MM-JJ » → J / S / R. */
  planDays?: Record<string, PlanLetter>;
  subs: PushSub[];
  /** Les tâches du responsable qui me visent (mon équipe ou moi) : le planning décide ensuite jour par jour. */
  tasks: Task[];
  /** Clés « tâche@journée » déjà cochées. */
  done: Set<string>;
  /** Mode « un seul s'en occupe » : clé « tâche@journée » → collègue qui l'a prise. */
  claims: Map<string, string>;
  /** Refusée / transmise / abandonnée : clé « tâche@journée » → statut. Plus aucun rappel pour ces tâches. */
  outcomes: Map<string, string>;
  /** Heure de relève de la personne (celle de son resto) : fin de l'équipe Jour. */
  handover: number;
  /** Horaires de son resto (fuseau, ouverture, fin…). Absent : ceux de #hb. */
  svc?: ServiceConfig;
  /** Envoyer le bilan X minutes avant la fin de l'équipe. */
  bilanLead: number;
  /**
   * Missions actives (rappels quotidiens SANS case à cocher). Le planning décide ensuite jour par jour : jamais en repos,
   * jamais hors de mon service. Une mission n'entre ni dans les relances, ni dans le bilan, ni dans le suivi.
   */
  missions?: Mission[];
  /** Resto ACTIF de la personne (plusieurs restos dans la même base : tout ce qu'elle reçoit vient de lui). */
  restoId?: string;
  /** Son nom et son adresse courte (icône des notifications) ; `multi` : la personne est dans plusieurs restos. */
  resto?: { slug: string; nom: string; multi: boolean };
  /** Tâches qu'un collègue m'a transmises et que j'ai acceptées (marquées transferOnly), pour le bilan. */
  transferTasks: Task[];
  /** Clés « tâche@journée » de ces tâches. */
  transferIn: Set<string>;
};
/** Un message à envoyer à tous les appareils d'une personne (le texte est composé ici, pas en base). */
export type Notice = {
  userId: string;
  subs: PushSub[];
  taskId: string;
  /** Journée de service concernée. */
  serviceDate?: string;
  /** Pourquoi une tâche reportée revient : « transfer » = le début de mon équipe, pour une tâche transmise. */
  why?: string | null;
  /** Événement de la boîte d'envoi : refus, transmission reçue, transmission refusée, sans réponse. */
  kind?: string;
  /** Motif ou message. */
  detail?: string | null;
  /** Titre de la tâche. */
  title: string;
  /** Prénom de l'autre personne (qui s'en occupe, qui a refusé ou changé son planning). */
  who?: string;
};
export type Followups = { relances: Notice[]; postponed: Notice[] };
export type Notices = { claims: Notice[]; outbox: Notice[] };
/** Résumé de fin d'équipe pour le responsable (le verrou « une seule fois par équipe et journée » est en base). */
export type ManagerSummary = { total: number; lines: { prenom: string; count: number }[]; managers: { userId: string; subs: PushSub[] }[] };
/** Bilan de fin de service à relancer (le premier n'a pas été ouvert). */
export type BilanReminder = { userId: string; serviceDate: string; team: "jour" | "soir"; subs: PushSub[] };
/** Un resto et sa relève : le planificateur traite chaque resto à SES heures (fin d'équipe, bilan, résumé). */
export type TickResto = { id: string; handover: number; svc?: ServiceConfig };
/** Résumé de fin d'équipe d'UN resto (envoyé à ses seuls responsables). */
export type RestoSummary = ManagerSummary & { restoId: string };
export type TickDb = {
  loadTargets(serviceDates: string[]): Promise<Target[]>;
  /** Réserve un créneau : true si c'est le premier à le faire (donc le seul qui enverra). */
  claim(userId: string, taskId: string, serviceDate: string, slotAtIso: string): Promise<boolean>;
  removeSubscription(endpoint: string): Promise<void>;
  /** Relances à envoyer maintenant (déjà « réservées » en base : chacune ne sort qu'une fois) et tâches reportées qui reviennent. */
  followups(): Promise<Followups>;
  /** « Un collègue s'en occupe », refus, transmissions et changements de planning (chacune ne sort qu'une fois). */
  notices(): Promise<Notices>;
  /** Réserve un rappel de mission (personne, mission, journée, créneau) : true la première fois seulement (verrou anti-doublon). */
  missionClaim?(userId: string, missionId: string, serviceDate: string, slotAtIso: string): Promise<boolean>;
  /** Réserve le bilan d'une personne (journée + équipe) : true la première fois seulement. */
  bilanClaim(userId: string, serviceDate: string, team: "jour" | "soir", remaining: number): Promise<boolean>;
  /** Seconds rappels du bilan à envoyer (10 min après le premier, bilan non ouvert) ; chacun ne sort qu'une fois. */
  bilanReminders(): Promise<BilanReminder[]>;
  /** Les restos et leur relève (absent : un seul resto, avec la relève des personnes). */
  restaurants?(): Promise<TickResto[]>;
  /** Résumés de fin d'équipe, un par resto dont l'équipe vient de finir (la base vérifie l'heure de chaque resto et le « une seule fois »). */
  managerSummaries?(serviceDate: string, team: "jour" | "soir"): Promise<RestoSummary[]>;
  /** Résumé de fin d'équipe (tâches non faites) pour les responsables ; vide si rien à signaler ou déjà envoyé. */
  managerSummary?(serviceDate: string, team: "jour" | "soir"): Promise<ManagerSummary>;
  /** Enregistre le BILAN de fin de service de chaque personne dont le planning indique cette équipe (une seule fois par personne, journée et équipe). */
  closeService?(serviceDate: string, team: "jour" | "soir", restoId?: string): Promise<number>;
  /** Journal d'anomalies (échec d'envoi, abonnement expiré…). Facultatif : un échec d'écriture ne doit jamais bloquer le planificateur. */
  anomaly?(kind: string, userId: string | null, detail: string): Promise<void>;
};
export type SendResult = "ok" | "gone" | "error";
export type PushPayload = {
  title: string;
  body: string;
  tag: string;
  url: string;
  /** Icône et pastille du resto concerné (adresses de l'app) : la notification porte SON image. */
  icon?: string;
  badge?: string;
};

/**
 * Habille un message aux couleurs du resto de la personne : son icône et, si elle travaille dans plusieurs restos,
 * son nom devant le texte (« Chez Léa · 12h00 · Caisse ») pour savoir d'où vient le rappel.
 */
export function decorate(payload: PushPayload, resto: Target["resto"]): PushPayload {
  if (!resto) return payload;
  const icons = { icon: `/r/${resto.slug}/icon/192`, badge: `/r/${resto.slug}/icon/32` };
  if (!resto.multi) return { ...payload, ...icons };
  return { ...payload, ...icons, body: payload.body ? `${resto.nom} · ${payload.body}` : resto.nom };
}
export type Sender = (sub: PushSub, payload: PushPayload) => Promise<SendResult>;

/** Un rappel en retard de plus de 5 minutes n'est plus envoyé (le cron a pu sauter une minute, pas plus). */
export const GRACE_MS = 5 * 60_000;
/** Le résumé de fin d'équipe peut partir jusqu'à 15 min après la fin (le verrou en base garantit qu'il ne sort qu'une fois). */
const SUMMARY_WINDOW_MS = 15 * 60_000;
/** Le bilan de fin de service s'enregistre dans l'heure qui suit la fin de l'équipe (rejouable : jamais écrasé). */
const CLOSE_WINDOW_MS = 60 * 60_000;

export type TickResult = {
  checked: number;
  sent: number;
  skippedDone: number;
  skippedClaimed: number;
  skippedOutcome: number;
  duplicates: number;
  removedSubs: number;
  relances: number;
  postponed: number;
  claims: number;
  outbox: number;
  bilans: number;
  bilanReminders: number;
  /** Rappels de mission envoyés, et rappels écartés parce qu'ils étaient déjà partis (verrou). */
  missions: number;
  missionDuplicates: number;
  /** Résumés de fin d'équipe envoyés aux responsables. */
  summaries: number;
  /** Bilans de fin de service enregistrés (une ligne par personne). */
  closures: number;
  /** Notifications effectivement remises au service push, et échecs d'envoi. */
  delivered: number;
  failed: number;
};

export async function runTick(now: Date, db: TickDb, send: Sender): Promise<TickResult> {
  // Journée en cours + précédente (un rappel d'après minuit appartient à la journée de la veille), À L'HEURE DE CHAQUE RESTO :
  // on charge large (veille, jour, lendemain) puis chaque personne ne regarde que les deux journées de SON resto.
  const today = serviceDate(now, DEFAULT_SERVICE);
  const targets = await db.loadTargets([addDays(today, -1), today, addDays(today, 1)].map(dateKey));
  const svcOf = (x: { svc?: ServiceConfig; handover: number }): ServiceConfig => x.svc ?? { ...DEFAULT_SERVICE, handover: x.handover };
  const daysOf = (c: ServiceConfig) => {
    const d = serviceDate(now, c);
    return [addDays(d, -1), d];
  };
  const result: TickResult = { checked: 0, sent: 0, skippedDone: 0, skippedClaimed: 0, skippedOutcome: 0, duplicates: 0, removedSubs: 0, relances: 0, postponed: 0, claims: 0, outbox: 0, bilans: 0, bilanReminders: 0, missions: 0, missionDuplicates: 0, summaries: 0, closures: 0, delivered: 0, failed: 0 };

  const restoOf = new Map(targets.map((t) => [t.userId, t.resto]));
  const deliver = async (subs: PushSub[], raw: PushPayload, userId: string | null = null) => {
    const payload = decorate(raw, userId ? restoOf.get(userId) : undefined);
    let ok = 0;
    for (const sub of subs) {
      const r = await send(sub, payload);
      if (r === "ok") {
        ok++;
        result.delivered++;
      } else if (r === "gone") {
        await db.removeSubscription(sub.endpoint); // appareil désinscrit ou app désinstallée
        result.removedSubs++;
        await db.anomaly?.("abonnement_expire", userId, "appareil désinscrit, abonnement supprimé").catch(() => undefined);
      } else {
        result.failed++;
        await db.anomaly?.("echec_envoi", userId, `envoi refusé par le service push (« ${payload.title.slice(0, 60)} »)`).catch(() => undefined);
      }
    }
    return ok;
  };

  const planningOf = (t: Target): Planning => ({ week: t.schedule, days: t.planDays ?? {} });
  for (const t of targets) {
    if (t.subs.length === 0) continue;
    const svc = svcOf(t);
    for (const sDate of daysOf(svc)) {
      for (const p of visiblePlan(t.tasks, sDate, planningOf(t), undefined, svc)) {
        const done = t.done.has(p.key);
        const holder = t.claims.get(p.key);
        for (const slot of notificationSlots(p.task, sDate, { team: myTeam(planningOf(t), sDate), handover: t.handover, svc })) {
          const late = now.getTime() - slot.at.getTime();
          if (late < 0 || late >= GRACE_MS) continue; // pas encore l'heure, ou trop tard
          result.checked++;
          if (done && p.task.untilDone) {
            result.skippedDone++;
            continue;
          }
          if (t.outcomes.has(p.key)) {
            result.skippedOutcome++; // refusée, transmise ou abandonnée : plus de rappel
            continue;
          }
          if (holder && holder !== t.userId) {
            result.skippedClaimed++; // un collègue s'en occupe déjà : inutile de me déranger
            continue;
          }
          // On réserve le créneau AVANT d'envoyer : si deux appels se chevauchent, un seul peut envoyer.
          const first = await db.claim(t.userId, p.task.id, dateKey(sDate), slot.at.toISOString());
          if (!first) {
            result.duplicates++;
            continue;
          }
          const { title, body } = buildSlotNotification(p.task, slot.ext, svc);
          result.sent += await deliver(t.subs, { title, body, tag: p.key, url: taskUrl(p.task.id, dateKey(sDate)) }, t.userId);
        }
      }
    }
  }

  // Missions : un simple rappel par notification. Pas de case, pas de statut, pas de relance, pas de bilan : on réserve seulement le
  // créneau (verrou anti-doublon), puis on envoie. Planning respecté : jamais pour quelqu'un en repos ni en dehors de son service.
  if (db.missionClaim) {
    for (const t of targets) {
      if (t.subs.length === 0 || !t.missions?.length) continue;
      const svc = svcOf(t);
      for (const sDate of daysOf(svc)) {
        const team = myTeam(planningOf(t), sDate);
        if (!team) continue; // repos ou planning non indiqué : aucune mission
        for (const m of t.missions) {
          for (const slot of missionSlots(m, sDate, team, t.handover, svc)) {
            const late = now.getTime() - slot.at.getTime();
            if (late < 0 || late >= GRACE_MS) continue;
            if (!(await db.missionClaim(t.userId, m.id, dateKey(sDate), slot.at.toISOString()))) {
              result.missionDuplicates++;
              continue;
            }
            const { title, body } = buildMissionNotification(m);
            result.missions += await deliver(t.subs, { title, body, tag: `mission:${m.id}:${dateKey(sDate)}:${slot.ext}`, url: missionUrl(m.id, dateKey(sDate)) }, t.userId);
          }
        }
      }
    }
  }

  // Relances : personne n'a réagi (ni ouvert, ni Vu, ni Je m'en occupe, ni Fait, ni Reporter) après le délai réglé en base.
  const dayOf = (n: Notice) => n.serviceDate ?? dateKey(today);
  const f = await db.followups();
  for (const n of f.relances) {
    const { title, body } = buildRelanceNotification(n.title);
    result.relances += (await deliver(n.subs, { title, body, tag: `${n.taskId}@${dayOf(n)}`, url: taskUrl(n.taskId, dayOf(n)) }, n.userId)) > 0 ? 1 : 0;
  }
  for (const n of f.postponed) {
    const { title, body } = n.why === "transfer" ? buildTransferStartNotification(n.who ?? null, n.title) : buildPostponedNotification(n.title);
    result.postponed += (await deliver(n.subs, { title, body, tag: `${n.taskId}@${dayOf(n)}`, url: taskUrl(n.taskId, dayOf(n)) }, n.userId)) > 0 ? 1 : 0;
  }

  // « Untel s'en occupe » (même étiquette que le rappel : la notification précédente est remplacée).
  const notices = await db.notices();
  for (const n of notices.claims) {
    const { title, body } = buildClaimNotification(n.who ?? "Un collègue", n.title);
    result.claims += (await deliver(n.subs, { title, body, tag: `${n.taskId}@${dayOf(n)}`, url: taskUrl(n.taskId, dayOf(n)) }, n.userId)) > 0 ? 1 : 0;
  }
  for (const n of notices.outbox) {
    const day = dayOf(n);
    let text: { title: string; body: string };
    let url = taskUrl(n.taskId, day);
    switch (n.kind) {
      case "transfer":
        text = buildTransferNotification(n.who ?? "Un collègue", n.title, n.detail);
        break;
      case "transfer_declined":
        text = buildDeclinedNotification(n.who ?? null, n.title);
        url = bilanUrl(day);
        break;
      case "transfer_expired":
        text = buildTransferExpiredNotification(n.who ?? null, n.title);
        url = bilanUrl(day);
        break;
      case "planning":
        text = buildPlanningNotification(n.who ?? "Un caissier", n.detail);
        url = "/equipe";
        break;
      case "courses":
        text = buildCoursesNotification(n.who ?? "Un collègue", n.detail);
        url = coursesUrl;
        break;
      default:
        // refus d'un caissier : le responsable est prévenu, et retrouve le détail dans « Suivi du service »
        text = buildDeclinedNotification(n.who ?? "Un collègue", n.title, n.detail);
        url = suiviUrl(n.serviceDate);
    }
    result.outbox += (await deliver(n.subs, { ...text, tag: n.kind === "courses" ? `courses:${n.detail ?? ""}` : `evt:${n.taskId}:${n.kind}`, url }, n.userId)) > 0 ? 1 : 0;
  }

  // Bilan de fin de service : « Il te reste X tâches non faites » (rien s'il ne reste rien), X minutes avant la fin de mon équipe.
  const bilanTaskInput = (t: Target) => ({
    tasks: [...t.tasks, ...t.transferTasks],
    uid: t.userId,
    handover: t.handover,
    transferIn: t.transferIn,
    isDone: (k: string) => t.done.has(k),
    holder: (k: string) => t.claims.get(k),
    outcome: (k: string) => t.outcomes.get(k),
    svc: svcOf(t),
  });
  for (const t of targets) {
    if (t.subs.length === 0) continue;
    const svc = svcOf(t);
    for (const sDate of daysOf(svc)) {
      const team = myTeam(planningOf(t), sDate);
      if (!team) continue; // repos ou planning non indiqué : pas de bilan
      const nowMs = now.getTime();
      if (nowMs < bilanAt(team, t.handover, sDate, t.bilanLead, svc).getTime() || nowMs >= teamEndAt(team, t.handover, sDate, svc).getTime() + GRACE_MS) continue;
      const remaining = pendingTasks(bilanTaskInput(t), sDate, team).length;
      if (remaining === 0) continue; // rien à signaler : aucune notification
      if (!(await db.bilanClaim(t.userId, dateKey(sDate), team, remaining))) continue; // déjà envoyé
      const { title, body } = buildBilanNotification(remaining);
      result.bilans += (await deliver(t.subs, { title, body, tag: `bilan:${dateKey(sDate)}`, url: bilanUrl(dateKey(sDate), team) }, t.userId)) > 0 ? 1 : 0;
    }
  }
  // Second (et dernier) rappel : 10 minutes plus tard si le bilan n'a pas été ouvert, et seulement s'il reste des tâches.
  for (const r of await db.bilanReminders()) {
    const t = targets.find((x) => x.userId === r.userId);
    if (!t) continue;
    const remaining = pendingTasks(bilanTaskInput(t), parseDateKey(r.serviceDate), r.team).length;
    if (remaining === 0) continue;
    const { title, body } = buildBilanNotification(remaining, true);
    result.bilanReminders += (await deliver(r.subs.length ? r.subs : t.subs, { title, body, tag: `bilan:${r.serviceDate}`, url: bilanUrl(r.serviceDate, r.team) }, t.userId)) > 0 ? 1 : 0;
  }

  // Plusieurs restos : chacun à SES heures (relève). Sans liste (ancienne base, tests) : un seul resto, à la relève des personnes.
  const restos: { id?: string; handover: number; svc?: ServiceConfig }[] = (await db.restaurants?.().catch(() => [])) ?? [];
  if (restos.length === 0) restos.push({ handover: targets[0]?.handover ?? DEFAULT_SERVICE.handover, svc: targets[0]?.svc });
  const teams = ["jour", "soir"] as Team[];

  // Fin de service : le BILAN de chaque personne s'enregistre tout seul à la fin de son équipe (puis l'app passe en « repos »).
  if (db.closeService) {
    for (const r of restos) {
      const svc = svcOf(r);
      for (const sDate of daysOf(svc)) {
        for (const team of teams) {
          const late = now.getTime() - teamEndAt(team, r.handover, sDate, svc).getTime();
          if (late < 0 || late >= CLOSE_WINDOW_MS) continue;
          result.closures += await db.closeService(dateKey(sDate), team, r.id);
        }
      }
    }
  }

  // Responsable : à la fin de chaque équipe, les tâches NON FAITES par caissier (une seule fois par équipe et journée, rien s'il ne reste rien).
  // Chaque resto n'envoie qu'à SES responsables, avec les prénoms de SON équipe.
  const sendSummary = async (sum: ManagerSummary, sDate: Date, team: Team) => {
    if (sum.total === 0) return;
    const { title, body } = buildManagerSummaryNotification(team, sum.total, sum.lines);
    for (const m of sum.managers) result.summaries += (await deliver(m.subs, { title, body, tag: `resume:${dateKey(sDate)}:${team}`, url: suiviUrl(dateKey(sDate)) }, m.userId)) > 0 ? 1 : 0;
  };
  if (db.managerSummaries || db.managerSummary) {
    const asked = new Set<string>();
    for (const r of restos) {
      const svc = svcOf(r);
      for (const sDate of daysOf(svc)) {
        for (const team of teams) {
          const late = now.getTime() - teamEndAt(team, r.handover, sDate, svc).getTime();
          if (late < 0 || late >= SUMMARY_WINDOW_MS) continue;
          const key = `${dateKey(sDate)}|${team}`;
          if (asked.has(key)) continue; // la base traite d'un coup tous les restos dont l'équipe vient de finir
          asked.add(key);
          if (db.managerSummaries) for (const sum of await db.managerSummaries(dateKey(sDate), team)) await sendSummary(sum, sDate, team);
          else if (db.managerSummary) await sendSummary(await db.managerSummary(dateKey(sDate), team), sDate, team);
        }
      }
    }
  }
  return result;
}
