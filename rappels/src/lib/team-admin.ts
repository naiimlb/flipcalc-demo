"use client";

import { getSupabase } from "./supabase";

// Arrivée des employés et accès : tout passe par des fonctions SQL qui vérifient le rôle ET le resto (la base refuse le reste).

export type InvitationCheck = { ok: true; resto: string; sigle: string; role: "caissier" | "responsable" } | { ok: false };
export type Invitation = { id: string; code: string; role: "caissier" | "responsable"; createdAt: string; expiresAt: string; maxUses: number; uses: number; revoked: boolean; createdBy: string | null };
export type Member = { userId: string; prenom: string; email: string; role: "caissier" | "responsable"; actif: boolean; moi: boolean; coursesAcces: boolean };
export type MyResto = { id: string; nom: string; sigle: string; role: "caissier" | "responsable"; courant: boolean };

export { isCodeShape, normalizeCode, prettyCode } from "./invite-code";
import { normalizeCode } from "./invite-code";
/** Lien à partager : ouvre la création de compte avec le code déjà rempli (un compte existant est envoyé vers « Rejoindre »). */
export const inviteLink = (code: string, origin = typeof window === "undefined" ? "" : window.location.origin, slug?: string | null) =>
  slug ? `${origin}/r/${slug}?code=${normalizeCode(code)}` : `${origin}/inscription?code=${normalizeCode(code)}`;
/** Lien d'installation de l'app d'un resto : sa page, avec son nom et son icône à l'installation. */
export const installLink = (slug: string, origin = typeof window === "undefined" ? "" : window.location.origin) => `${origin}/r/${slug}`;

function fail(e: { message?: string; code?: string }): never {
  const m = e.message ?? "";
  if (e.code === "42501" || /réservé|non autorisé|pas membre/i.test(m)) throw new Error(/pas membre/.test(m) ? "Ce membre n'est pas dans ton resto." : "Réservé au responsable.");
  if (/propre compte/.test(m)) throw new Error("Pas sur ton propre compte.");
  if (/durée|utilisations|rôle|trop de codes/.test(m)) throw new Error(m.charAt(0).toUpperCase() + m.slice(1) + ".");
  if (!e.code && /failed to fetch|load failed|network/i.test(m)) throw new Error("Pas de réseau : réessaie dans un instant.");
  throw new Error("Impossible pour le moment. Réessaie.");
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

export const checkInvitation = (code: string) => rpc<InvitationCheck>("invitation_check", { p_code: normalizeCode(code) });
export const joinWithCode = (code: string) => rpc<{ ok: boolean; resto?: string; deja_membre?: boolean }>("join_with_code", { p_code: normalizeCode(code) });
export const createInvitation = (role: "caissier" | "responsable", days: number, maxUses: number) =>
  rpc<{ id: string; code: string; expires_at: string }>("invitation_create", { p_role: role, p_days: days, p_max_uses: maxUses });
export const revokeInvitation = (id: string) => rpc<void>("invitation_revoke", { p_id: id });
export const setMemberRole = (userId: string, role: "caissier" | "responsable") => rpc<void>("member_set_role", { p_user: userId, p_role: role });
export const setMemberActive = (userId: string, actif: boolean) => rpc<void>("member_set_active", { p_user: userId, p_actif: actif });
export const setOpenSignup = (on: boolean) => rpc<void>("resto_set_inscription_libre", { p_on: on });
export const switchResto = (id: string) => rpc<void>("switch_resto", { p_resto: id });

export async function listInvitations(): Promise<Invitation[]> {
  type R = { id: string; code: string; role: string; created_at: string; expires_at: string; max_uses: number; uses: number; revoked: boolean; created_by: string | null };
  return ((await rpc<R[]>("invitation_list")) ?? []).map((r) => ({ id: r.id, code: r.code, role: r.role === "responsable" ? "responsable" : "caissier", createdAt: r.created_at, expiresAt: r.expires_at, maxUses: r.max_uses, uses: r.uses, revoked: r.revoked, createdBy: r.created_by }));
}
export async function listMembers(): Promise<Member[]> {
  type R = { user_id: string; prenom: string; email: string; role: string; actif: boolean; moi: boolean };
  const rows = (await rpc<R[]>("members_list")) ?? [];
  // L'accès Courses vient d'une fonction à part ; si elle échoue (ancienne base), personne n'est marqué « avec accès ».
  const acces = new Set(((await rpc<{ user_id: string; courses_acces: boolean }[]>("courses_acces_liste").catch(() => [])) ?? []).filter((a) => a.courses_acces).map((a) => a.user_id));
  return rows.map((r) => ({ userId: r.user_id, prenom: r.prenom, email: r.email, role: r.role === "responsable" ? "responsable" : "caissier", actif: r.actif, moi: r.moi, coursesAcces: acces.has(r.user_id) }));
}
export async function myRestaurants(): Promise<MyResto[]> {
  type R = { id: string; nom: string; sigle: string; role: string; courant: boolean };
  return ((await rpc<R[]>("my_restaurants")) ?? []).map((r) => ({ id: r.id, nom: r.nom, sigle: r.sigle, role: r.role === "responsable" ? "responsable" : "caissier", courant: r.courant }));
}
/** Mon resto actif : nom et « inscription libre » (lu sur la fiche, que la base ne montre qu'à ses membres). */
export async function currentResto(id: string): Promise<{ nom: string; sigle: string; slug: string | null; inscriptionLibre: boolean } | null> {
  const { data, error } = await getSupabase().from("restaurants").select("nom,sigle,slug,inscription_libre").eq("id", id).maybeSingle();
  if (error || !data) return null;
  const r = data as { nom: string; sigle: string; slug: string | null; inscription_libre: boolean };
  return { nom: r.nom, sigle: r.sigle, slug: r.slug, inscriptionLibre: r.inscription_libre };
}
