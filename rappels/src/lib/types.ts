import type { Handover, PlanLetter, TeamPref } from "./service";

/** Catégories par défaut (celles de #hb). Chaque resto a SA liste dans sa fiche ; « Autre » existe toujours. */
export const CATEGORIES = ["Caisse", "Salle", "Stock", "Hygiène", "Autre"] as const;
export type Category = string;
/** Liste propre d'un resto : sans doublon ni vide, 24 caractères au plus, « Autre » toujours en dernier. */
export function normalizeCategories(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [...CATEGORIES];
  const out: string[] = [];
  for (const c of list) {
    const v = typeof c === "string" ? c.trim().slice(0, 24) : "";
    if (v && v !== "Autre" && !out.includes(v)) out.push(v);
  }
  return [...out.slice(0, 20), "Autre"];
}

export const REMINDERS = [0, 5, 15] as const;
export type Reminder = (typeof REMINDERS)[number];

export type Task = {
  id: string;
  title: string;
  category: Category;
  /** Heure de la tâche, "HH:MM" (journée de service de 11h à 2h). */
  time: string;
  /** Jours de SERVICE concernés, 0 = lundi … 6 = dimanche. La journée démarre à 11h ce jour-là et finit à 2h du matin. */
  days: number[];
  /** Tâche ponctuelle : date du service concerné ("YYYY-MM-DD"). Sans elle, la tâche suit `days`. */
  date?: string;
  /** Pour quelle équipe : jour, soir ou les deux. */
  team: TeamPref;
  /** Rappel X minutes avant l'heure de la tâche (0 = à l'heure). */
  remind: number;
  /** Répéter le rappel toutes les X minutes (absent = une seule fois). */
  repeatEvery?: number;
  /** Fin de la fenêtre de répétition, "HH:MM" (facultative : sans elle, les rappels durent jusqu'à la fin de l'équipe). */
  endTime?: string;
  /** « Dans la journée » : pas d'heure précise (la tâche passe après celles qui ont une heure). `time` ne sert alors que de repère. */
  noTime?: boolean;
  /** Tâche sans heure : heure de début des rappels, "HH:MM" (absent = début de service du caissier). */
  remindFrom?: string;
  /** Nombre maximum de rappels pour une journée (absent = pas de plafond). */
  maxReminders?: number;
  /** Les rappels s'arrêtent dès que la tâche est cochée. */
  untilDone: boolean;
  /** Tâche en pause : ni affichée, ni rappelée. */
  paused: boolean;
  note?: string;
  /** Tâche visant UN caissier précis (sinon : toute l'équipe choisie). */
  targetUser?: string;
  /** Tâche archivée (créée autrefois par un caissier) : invisible dans les écrans normaux, jamais rappelée. */
  archived?: boolean;
  /** Tâche assignée par un responsable (ancien modèle). */
  assigned?: boolean;
  /** Tâche créée par le mode test : jamais affichée dans les écrans normaux de son créateur. */
  isTest?: boolean;
  /** Date de création (ISO) : l'historique n'affiche rien avant. */
  createdAt?: string;
  /** Créateur de la tâche (absent = une tâche que je viens de créer sur cet appareil). */
  ownerId?: string;
  /** « each » = chacun la fait, « one » = le premier qui s'en occupe la prend pour tous. */
  shareMode?: ShareMode;
  /** Visible seulement parce qu'un collègue me l'a TRANSMISE pour une journée précise (pas une tâche récurrente à moi). */
  transferOnly?: boolean;
};

/** Issue d'une tâche pour une journée quand elle n'est pas faite (« non faite » se déduit : fin d'équipe passée). */
export type OutcomeStatus = "declined" | "handed" | "abandoned";
export type Outcome = { status: OutcomeStatus; reason?: string };
/** Statut d'une occurrence (une tâche, une personne, une journée de service). */
export type OccStatus = "todo" | "seen" | "postponed" | "done" | "declined" | "handed" | "abandoned" | "missed";
export const OCC_LABEL: Record<OccStatus, string> = {
  todo: "À faire",
  seen: "Vue",
  postponed: "Reportée",
  done: "Faite",
  declined: "Refusée",
  handed: "Transmise",
  abandoned: "Abandonnée",
  missed: "Non faite",
};

export type TransferStatus = "pending" | "accepted" | "declined" | "expired" | "closed";
/** Une tâche transmise à la prochaine équipe (une ligne par destinataire ; « toute l'équipe » = un même groupe). */
export type Transfer = {
  id: string;
  groupId: string;
  taskId: string;
  /** Journée de service d'où part la tâche. */
  serviceDate: string;
  /** Journée de service de la prochaine équipe. */
  targetDate: string;
  targetTeam: "jour" | "soir";
  fromUser: string;
  fromPrenom: string;
  toUser: string;
  toPrenom: string;
  wholeTeam: boolean;
  message?: string;
  status: TransferStatus;
};

export type ShareMode = "each" | "one";

/** Je peux la modifier : c'est la mienne (donc je suis le responsable qui l'a créée). */
export const isMine = (t: Task, uid: string) => !t.ownerId || t.ownerId === uid;

/** Bilan de fin de service ENREGISTRÉ à la fin de mon équipe (une ligne par journée et équipe). */
export type Closure = {
  serviceDate: string;
  team: "jour" | "soir";
  total: number;
  done: number;
  missed: number;
  declined: number;
  handed: number;
  abandoned: number;
  missedTasks: { id: string; title: string; time: string }[];
  closedAt: string;
};

export type Claim = { userId: string; prenom: string };

export type Role = "caissier" | "responsable";

/** restoId : resto ACTIF (null = rattaché à aucun resto : l'app demande un code d'invitation). */
export type Profile = { id: string; email: string; prenom: string; role: Role; restoId?: string | null; /** Compte technique du super admin, avec une session valide (jamais rattaché à un resto). */ superAdmin?: boolean; /** Le resto actif est suspendu ou à la corbeille : la personne n'y voit rien. */ restoOff?: { statut: "suspendu" | "supprime"; nom: string } };

export type Settings = {
  /** Rappel proposé par défaut pour les nouvelles tâches. */
  defaultRemind: Reminder;
  /** Recevoir les rappels (dans l'app, et en notification si autorisée). */
  notify: boolean;
  /** Heure de relève entre l'équipe jour et l'équipe soir, en minutes depuis minuit (18h00 ou 18h30) : réglage du responsable, le même pour tous. */
  handover: Handover;
  /** Responsable : être prévenu d'un changement de planning, d'un refus, et du résumé de fin d'équipe. */
  managerNotify: boolean;
  /** Mon planning : 7 lettres lundi → dimanche (J = jour, S = soir, R = repos, - = pas indiqué), ou null. */
  schedule: string | null;
  /** Envoyer le bilan de fin de service X minutes avant la fin de mon équipe. */
  bilanLead: number;
};

export type AppState = {
  tasks: Task[];
  /** "<taskId>@<date du service>" → fait. */
  done: Record<string, true>;
  /** Rappels déjà envoyés sur CET appareil (non synchronisé), même clé que `done`. */
  notified: Record<string, true>;
  /** Mode « un seul s'en occupe » : qui a pris la tâche, par clé « tâche@journée ». */
  claims: Record<string, Claim>;
  /** Mes tâches créées par le mode test (is_test) : séparées des vraies, visibles seulement dans la section Test. */
  testTasks: Task[];
  /** Refusées / transmises / abandonnées, par clé « tâche@journée ». */
  outcomes: Record<string, Outcome>;
  /** Transmissions envoyées et reçues (récentes). */
  transfers: Transfer[];
  /** Exceptions de MON planning : « AAAA-MM-JJ » → J / S / R (les jours qui ne suivent pas ma semaine type). */
  planDays: Record<string, PlanLetter>;
  /** Mes bilans de fin de service enregistrés : clé « AAAA-MM-JJ|jour » ou « …|soir ». */
  closures: Record<string, Closure>;
  /** Responsable : les tâches archivées (créées autrefois par un caissier), séparées des tâches actives. */
  archivedTasks: Task[];
  settings: Settings;
  profile: Profile;
  /** Catégories de tâches du resto actif (sa fiche), « Autre » en dernier. */
  categories: string[];
};

const KNOWN_EMOJI: Record<string, string> = {
  Caisse: "💶",
  Salle: "🪑",
  Stock: "📦",
  Hygiène: "🧼",
  Cuisine: "🍳",
  Bar: "🍹",
  Livraison: "🛵",
  Plonge: "🫧",
  Accueil: "👋",
  Autre: "⭐",
};
/** Pictogramme d'une catégorie (une catégorie propre à un resto, inconnue ici, a une étiquette). */
export const categoryEmoji = (c: string): string => KNOWN_EMOJI[c] ?? "🏷️";
