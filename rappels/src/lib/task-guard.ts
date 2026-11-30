/**
 * Une tâche refusée, transmise, abandonnée ou prise par un collègue ne se coche pas « par erreur » depuis la liste :
 * la case est désactivée, et on la rouvre explicitement depuis sa page (« Reprendre la tâche »).
 */
export const isLockedForTick = (takenBy: string | undefined | null, outcome: unknown): boolean => !!takenBy || !!outcome;
