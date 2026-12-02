"use client";

import { addDays, dateKey, parseDateKey } from "./service";
import { getSupabase } from "./supabase";
import { DEFAULT_PAY, monthBounds, type Advance, type PayRates, type Shift } from "./pay";

// Accès aux données de paie. Tout est PERSONNEL : on ne lit et n'écrit que les lignes du compte connecté (user_id = moi),
// et la base (RLS) le garantit AUSSI, pour tout le monde, responsable compris. Rien n'est gardé sur le téléphone (ni copie locale,
// ni journal d'erreurs) : ces montants ne sortent jamais de cet écran.

type ShiftRow = { id: string; work_date: string; start_at: string; end_at: string; break_min: number; deliveries: number; note: string | null; rate_cents: number; bonus_cents: number };
type AdvanceRow = { id: string; advance_date: string; amount_cents: number; note: string | null };

const SHIFT_COLS = "id,work_date,start_at,end_at,break_min,deliveries,note,rate_cents,bonus_cents";

const toShift = (r: ShiftRow): Shift => ({ id: r.id, workDate: r.work_date, startAt: r.start_at, endAt: r.end_at, breakMin: r.break_min, deliveries: r.deliveries, ...(r.note ? { note: r.note } : {}), rateCents: r.rate_cents, bonusCents: r.bonus_cents });
const toAdvance = (r: AdvanceRow): Advance => ({ id: r.id, date: r.advance_date, amountCents: r.amount_cents, ...(r.note ? { note: r.note } : {}) });

export type PayData = { rates: PayRates; shifts: Shift[]; advances: Advance[] };

/** Message honnête, sans détail technique ni montant. */
export class PayError extends Error {
  constructor(readonly network: boolean) {
    super(network ? "Pas de réseau : réessaie dans un instant." : "Impossible d'enregistrer. Réessaie.");
  }
}
const fail = (e: { message?: string; code?: string }, online = typeof navigator === "undefined" || navigator.onLine): never => {
  throw new PayError(!online || (!e.code && /failed to fetch|load failed|network/i.test(e.message ?? "")));
};

/** Mes réglages, mes saisies du mois (et la veille / le lendemain pour repérer un chevauchement) et mes avances du mois. */
export async function fetchPay(uid: string, month: string): Promise<PayData> {
  const sb = getSupabase();
  const { first, last } = monthBounds(month);
  const from = dateKey(addDays(parseDateKey(first), -1));
  const to = dateKey(addDays(parseDateKey(last), 1));
  const [rates, shifts, advances] = await Promise.all([
    sb.from("pay_settings").select("hourly_cents,delivery_cents").eq("user_id", uid).maybeSingle(),
    sb.from("pay_shifts").select(SHIFT_COLS).eq("user_id", uid).gte("work_date", from).lte("work_date", to).order("start_at"),
    sb.from("pay_advances").select("id,advance_date,amount_cents,note").eq("user_id", uid).gte("advance_date", first).lte("advance_date", last).order("advance_date"),
  ]);
  for (const r of [rates, shifts, advances]) if (r.error) fail(r.error);
  const rr = rates.data as { hourly_cents: number; delivery_cents: number } | null;
  return {
    rates: rr ? { hourlyCents: rr.hourly_cents, deliveryCents: rr.delivery_cents } : DEFAULT_PAY,
    shifts: ((shifts.data as ShiftRow[]) ?? []).map(toShift),
    advances: ((advances.data as AdvanceRow[]) ?? []).map(toAdvance),
  };
}

export async function fetchRates(uid: string): Promise<PayRates> {
  const { data, error } = await getSupabase().from("pay_settings").select("hourly_cents,delivery_cents").eq("user_id", uid).maybeSingle();
  if (error) fail(error);
  const r = data as { hourly_cents: number; delivery_cents: number } | null;
  return r ? { hourlyCents: r.hourly_cents, deliveryCents: r.delivery_cents } : DEFAULT_PAY;
}

/** Enregistre mon taux et ma prime. Les saisies déjà faites gardent leur taux : rien n'est recalculé. */
export async function saveRates(rates: PayRates): Promise<void> {
  const { error } = await getSupabase().rpc("pay_save_settings", { p_hourly_cents: rates.hourlyCents, p_delivery_cents: rates.deliveryCents });
  if (error) fail(error);
}

export type ShiftDraft = Omit<Shift, "id">;
const shiftFields = (d: ShiftDraft) => ({ work_date: d.workDate, start_at: d.startAt, end_at: d.endAt, break_min: d.breakMin, deliveries: d.deliveries, note: d.note ?? null, rate_cents: d.rateCents, bonus_cents: d.bonusCents });

export async function insertShift(uid: string, d: ShiftDraft): Promise<void> {
  const { error } = await getSupabase().from("pay_shifts").insert({ user_id: uid, ...shiftFields(d) });
  if (error) fail(error);
}
/** Plusieurs plages d'un coup : une seule requête, donc tout ou rien. */
export async function insertShifts(uid: string, drafts: ShiftDraft[]): Promise<void> {
  if (!drafts.length) return;
  const { error } = await getSupabase().from("pay_shifts").insert(drafts.map((d) => ({ user_id: uid, ...shiftFields(d) })));
  if (error) fail(error);
}
export async function updateShift(uid: string, id: string, d: ShiftDraft): Promise<void> {
  const { error } = await getSupabase().from("pay_shifts").update({ ...shiftFields(d), updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", uid);
  if (error) fail(error);
}
export async function deleteShift(uid: string, id: string): Promise<void> {
  const { error } = await getSupabase().from("pay_shifts").delete().eq("id", id).eq("user_id", uid);
  if (error) fail(error);
}

export type AdvanceDraft = Omit<Advance, "id">;
export async function insertAdvance(uid: string, d: AdvanceDraft): Promise<void> {
  const { error } = await getSupabase().from("pay_advances").insert({ user_id: uid, advance_date: d.date, amount_cents: d.amountCents, note: d.note ?? null });
  if (error) fail(error);
}
export async function updateAdvance(uid: string, id: string, d: AdvanceDraft): Promise<void> {
  const { error } = await getSupabase().from("pay_advances").update({ advance_date: d.date, amount_cents: d.amountCents, note: d.note ?? null, updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", uid);
  if (error) fail(error);
}
export async function deleteAdvance(uid: string, id: string): Promise<void> {
  const { error } = await getSupabase().from("pay_advances").delete().eq("id", id).eq("user_id", uid);
  if (error) fail(error);
}
