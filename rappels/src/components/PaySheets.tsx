"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AmountInput, IntInput } from "@/components/NumInput";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { formatEuro } from "@/lib/money";
import {
  bonusTotalCents,
  euroInputText,
  findOverlap,
  formatClock,
  formatDayShort,
  formatHM,
  gainCents,
  calcShift,
  paidMinutes,
  parseEuroInput,
  planningTimes,
  rangesInstants,
  validateRanges,
  type Advance,
  type DayRow,
  type PayRates,
  type Shift,
} from "@/lib/pay";
import { deleteAdvance, deleteShift, insertAdvance, insertShifts, PayError, updateAdvance, updateShift } from "@/lib/pay-data";
import { parisParts, type Planning } from "@/lib/service";
import { showToast } from "@/lib/toast";

const field = "block w-full min-w-0 max-w-full appearance-none rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold min-h-12 focus:border-pink"; // ≥ 16 px : iOS ne zoome pas
const label = "mb-1.5 block text-sm font-extrabold uppercase tracking-wide";
const ghost = "min-h-12 rounded-full border-2 border-line bg-white px-4 text-base font-bold disabled:opacity-50";
const primary = "min-h-12 rounded-full bg-pink px-4 text-base font-extrabold text-white shadow-pop disabled:opacity-50";

const pad = (n: number) => String(n).padStart(2, "0");
const clockOf = (iso: string) => {
  const p = parisParts(Date.parse(iso));
  return `${pad(p.h)}:${pad(p.min)}`;
};
const msg = (e: unknown) => (e instanceof PayError ? e.message : "Impossible d'enregistrer. Réessaie.");

// ------------------------------------------------------------------ une journée (saisie d'heures, une ou plusieurs plages)
type RangeForm = { key: number; start: string; end: string; deliveries: number };
const MAX_RANGES = 6;

export function ShiftSheet({
  uid, shift, date, rates, shifts, planning, handover, onSaved, onClose,
}: {
  uid: string;
  /** Saisie à modifier ; absente = nouvelle saisie. */
  shift?: Shift;
  date: string;
  rates: PayRates;
  /** Toutes mes saisies connues (pour prévenir d'un chevauchement). */
  shifts: Shift[];
  planning: Planning;
  handover: number;
  onSaved: () => void;
  onClose: () => void;
}) {
  const closeRef = useRef<(() => void) | null>(null);
  const [workDate, setWorkDate] = useState(shift?.workDate ?? date);
  const initial = shift ? { start: clockOf(shift.startAt), end: clockOf(shift.endAt) } : (planningTimes(planning, date, handover) ?? { start: "", end: "" });
  // Une saisie = une plage. La première est celle qu'on modifie ; les suivantes sont de nouvelles saisies du même jour.
  const [ranges, setRanges] = useState<RangeForm[]>([{ key: 0, start: initial.start, end: initial.end, deliveries: shift?.deliveries ?? 0 }]);
  const [nextKey, setNextKey] = useState(1);
  const [breakMin, setBreakMin] = useState(shift?.breakMin ?? 0); // la pause (facultative) s'applique à la 1re plage
  const [showBreak, setShowBreak] = useState((shift?.breakMin ?? 0) > 0);
  const [note, setNote] = useState(shift?.note ?? "");
  const [useCurrent, setUseCurrent] = useState(false);
  const [touched, setTouched] = useState(!!shift); // heures modifiées à la main : on ne les remplace plus
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Taux appliqué : celui de la saisie (jamais recalculé), sauf si je choisis d'utiliser mon taux actuel. Les nouvelles plages prennent le taux actuel.
  const rate = shift && !useCurrent ? shift.rateCents : rates.hourlyCents;
  const bonus = shift && !useCurrent ? shift.bonusCents : rates.deliveryCents;
  const differs = !!shift && (shift.rateCents !== rates.hourlyCents || shift.bonusCents !== rates.deliveryCents);
  const rateOf = (i: number) => (i === 0 ? rate : rates.hourlyCents);
  const bonusOf = (i: number) => (i === 0 ? bonus : rates.deliveryCents);

  const dayRanges = ranges.map((r, i) => ({ start: r.start, end: r.end, deliveries: r.deliveries, breakMin: i === 0 ? breakMin : 0 }));
  const problem = validateRanges(workDate, dayRanges);
  const inst = problem ? [] : rangesInstants(workDate, dayRanges);
  const calc = inst.map((t, i) => {
    const mins = paidMinutes(t!.startMs, t!.endMs, dayRanges[i]!.breakMin);
    return { mins, hours: gainCents(mins, rateOf(i)), prime: bonusTotalCents(dayRanges[i]!.deliveries, bonusOf(i)) };
  });
  const minutes = calc.reduce((a, c) => a + c.mins, 0);
  const hours = calc.reduce((a, c) => a + c.hours, 0);
  const prime = calc.reduce((a, c) => a + c.prime, 0);
  const deliveries = ranges.reduce((a, r) => a + r.deliveries, 0);
  const overlap = problem ? null : (inst.map((t) => findOverlap(t!.startMs, t!.endMs, shifts, shift?.id)).find(Boolean) ?? null);
  const nextDay = (i: number) => {
    const r = ranges[i]!;
    if (!r.start || !r.end) return false;
    return r.end < r.start || (i > 0 && r.start < ranges[i - 1]!.start);
  };

  const patch = (key: number, p: Partial<RangeForm>) => setRanges((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const addRange = () => {
    setRanges((rs) => [...rs, { key: nextKey, start: "", end: "", deliveries: 0 }]);
    setNextKey((k) => k + 1);
  };
  const removeRange = (key: number) => setRanges((rs) => rs.filter((r) => r.key !== key));

  const pickDate = (d: string) => {
    setWorkDate(d);
    if (!shift && !touched) {
      const p = planningTimes(planning, d, handover); // heures proposées d'après MON planning de ce jour
      if (p) setRanges((rs) => rs.map((r, i) => (i === 0 ? { ...r, start: p.start, end: p.end } : r)));
    }
  };

  async function save() {
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    const drafts = inst.map((t, i) => ({
      workDate,
      startAt: new Date(t!.startMs).toISOString(),
      endAt: new Date(t!.endMs).toISOString(),
      breakMin: dayRanges[i]!.breakMin,
      deliveries: dayRanges[i]!.deliveries,
      ...(i === 0 && note.trim() ? { note: note.trim() } : {}),
      rateCents: rateOf(i),
      bonusCents: bonusOf(i),
    }));
    try {
      if (shift) {
        await updateShift(uid, shift.id, drafts[0]!);
        await insertShifts(uid, drafts.slice(1));
      } else {
        await insertShifts(uid, drafts); // une seule requête : tout ou rien
      }
      showToast("✅ Journée enregistrée", `${formatHM(minutes)} · ${formatEuro(hours + prime)}`);
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!shift || !window.confirm("Supprimer cette saisie ?")) return;
    setBusy(true);
    try {
      await deleteShift(uid, shift.id);
      showToast("🗑️ Saisie supprimée", "Le mois est recalculé.");
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }

  const many = ranges.length > 1;
  return (
    <Sheet label={shift ? "Modifier la journée" : "Ajouter une journée"} onClose={onClose} closeRef={closeRef}>
      <p className="h-street text-2xl">{shift ? "Modifier la journée" : "Ajouter une journée"}</p>
      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="pay-date" className={label}>Date</label>
          <input id="pay-date" type="date" value={workDate} onChange={(e) => pickDate(e.target.value)} className={field} />
        </div>

        {ranges.map((r, i) => (
          <div key={r.key} className={many ? "space-y-3 rounded-3xl border-2 border-line p-3" : "space-y-4"} data-testid="pay-range">
            {many && (
              <div className="flex min-h-11 items-center justify-between">
                <p className="text-sm font-extrabold uppercase tracking-wide">Plage {i + 1}</p>
                {i > 0 && (
                  <button type="button" onClick={() => removeRange(r.key)} aria-label={`Retirer la plage ${i + 1}`} className="min-h-11 px-2 text-sm font-bold text-pink-deep underline">Retirer</button>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label htmlFor={`pay-start-${i}`} className={label}>Début</label>
                <input id={`pay-start-${i}`} type="time" value={r.start} onChange={(e) => { setTouched(true); patch(r.key, { start: e.target.value }); }} className={field} />
              </div>
              <div className="min-w-0">
                <label htmlFor={`pay-end-${i}`} className={label}>Fin</label>
                <input id={`pay-end-${i}`} type="time" value={r.end} onChange={(e) => { setTouched(true); patch(r.key, { end: e.target.value }); }} className={field} />
              </div>
            </div>
            {nextDay(i) && <p className="-mt-1 text-[13px] font-semibold text-pink-deep">🌙 Après minuit : la journée reste celle du début.</p>}
            <div>
              <label htmlFor={`pay-deliv-${i}`} className={label}>Livraisons{many ? ` (plage ${i + 1})` : ""}</label>
              <IntInput id={`pay-deliv-${i}`} value={r.deliveries} max={999} onChange={(n) => patch(r.key, { deliveries: n })} placeholder="0" className={`${field} text-center`} />
            </div>
            {i === 0 && (showBreak ? (
              <div>
                <label htmlFor="pay-break" className={label}>Pause non payée (min)</label>
                <IntInput id="pay-break" value={breakMin} max={600} onChange={setBreakMin} placeholder="0" className={`${field} text-center`} />
                <button type="button" onClick={() => { setBreakMin(0); setShowBreak(false); }} className="mt-1 min-h-11 text-sm font-bold text-pink-deep underline">Pas de pause</button>
              </div>
            ) : (
              <button type="button" onClick={() => setShowBreak(true)} className="-mt-1 min-h-11 text-sm font-bold text-pink-deep underline">+ Ajouter une pause non payée</button>
            ))}
          </div>
        ))}

        {ranges.length < MAX_RANGES && (
          <button type="button" onClick={addRange} className={`${ghost} w-full`}>+ Ajouter une plage horaire</button>
        )}
        {many === false && <p className="-mt-2 text-xs text-mute">Exemple : 8h–12h puis 20h–22h = deux plages.</p>}

        <div>
          <label htmlFor="pay-note" className={label}>Note <span className="font-medium normal-case text-mute">(facultatif)</span></label>
          <input id="pay-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={field} />
        </div>
      </div>

      {/* Calcul en direct */}
      <div role="status" aria-live="polite" className="mt-4 rounded-2xl bg-pink-soft p-3 text-[15px]">
        {problem ? (
          <p className="font-bold text-pink-deep">{problem}</p>
        ) : (
          <>
            {many && calc.map((c, i) => (
              <p key={ranges[i]!.key} className="flex justify-between text-[13px] text-mute"><span>Plage {i + 1} · {ranges[i]!.start} → {ranges[i]!.end}</span><span className="tabular-nums">{formatHM(c.mins)}</span></p>
            ))}
            <p className="flex justify-between font-bold"><span>Durée payée</span><span className="tabular-nums">{formatHM(minutes)}</span></p>
            <p className="flex justify-between"><span>Heures ({formatEuro(rate)}/h)</span><span className="font-bold tabular-nums">{formatEuro(hours)}</span></p>
            <p className="flex justify-between"><span>Livraisons ({deliveries} × {formatEuro(bonus)})</span><span className="font-bold tabular-nums">{formatEuro(prime)}</span></p>
            <p className="mt-1 flex justify-between border-t-2 border-white pt-1 text-lg font-extrabold text-pink-deep"><span>Total du jour</span><span className="tabular-nums">{formatEuro(hours + prime)}</span></p>
          </>
        )}
      </div>
      {overlap && (
        <p role="alert" className="mt-3 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">
          ⚠️ Cette saisie chevauche ta saisie du {formatDayShort(overlap.workDate)}, de {formatClock(overlap.startAt)} à {formatClock(overlap.endAt)}. Tu peux l&apos;enregistrer quand même.
        </p>
      )}
      {!shift && rates.hourlyCents === 0 && (
        <p className="mt-3 text-[13px] font-semibold text-pink-deep">
          Ton taux horaire n&apos;est pas renseigné : le gain des heures vaut 0 €. <Link href="/reglages" className="underline">Le renseigner</Link>
        </p>
      )}
      {differs && (
        <label className="mt-3 flex min-h-12 items-center gap-3 rounded-2xl border-2 border-line px-3 text-sm font-semibold">
          <input type="checkbox" checked={useCurrent} onChange={(e) => setUseCurrent(e.target.checked)} className="size-6 accent-[#ff1f6e]" />
          Utiliser mon taux actuel ({formatEuro(rates.hourlyCents)}/h) à la place de {formatEuro(shift!.rateCents)}/h
        </label>
      )}
      <SheetFooter>
        {error && <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}
        {problem ? (
          <p className="text-[13px] font-bold text-pink-deep">{problem}</p>
        ) : (
          <p className="flex items-baseline justify-between text-lg font-extrabold text-pink-deep"><span>Total du jour</span><span className="tabular-nums">{formatEuro(hours + prime)}</span></p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => closeRef.current?.()} className={ghost}>Annuler</button>
          <button type="button" disabled={busy || !!problem} onClick={save} className={primary}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
        {shift && (
          <button type="button" disabled={busy} onClick={remove} className="min-h-12 w-full rounded-full border-2 border-ink/15 bg-white text-base font-bold text-pink-deep disabled:opacity-50">🗑️ Supprimer cette saisie</button>
        )}
      </SheetFooter>
    </Sheet>
  );
}

// ------------------------------------------------------------------ une avance
export function AdvanceSheet({ uid, advance, date, onSaved, onClose }: { uid: string; advance?: Advance; date: string; onSaved: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [d, setD] = useState(advance?.date ?? date);
  const [amount, setAmount] = useState(advance ? euroInputText(advance.amountCents) : "");
  const [note, setNote] = useState(advance?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cents = parseEuroInput(amount, 10_000_000);

  async function save() {
    if (!cents || cents <= 0) return setError("Indique un montant.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return setError("Choisis une date.");
    setBusy(true);
    setError("");
    const draft = { date: d, amountCents: cents, ...(note.trim() ? { note: note.trim() } : {}) };
    try {
      if (advance) await updateAdvance(uid, advance.id, draft);
      else await insertAdvance(uid, draft);
      showToast("✅ Avance enregistrée", formatEuro(cents));
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }
  async function remove() {
    if (!advance || !window.confirm("Supprimer cette avance ?")) return;
    setBusy(true);
    try {
      await deleteAdvance(uid, advance.id);
      showToast("🗑️ Avance supprimée", "Le reste à toucher est recalculé.");
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }

  return (
    <Sheet label={advance ? "Modifier l'avance" : "Ajouter une avance"} onClose={onClose} closeRef={closeRef}>
      <p className="h-street text-2xl">{advance ? "Modifier l'avance" : "Ajouter une avance"}</p>
      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="adv-date" className={label}>Date</label>
          <input id="adv-date" type="date" value={d} onChange={(e) => setD(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor="adv-amount" className={label}>Montant (€)</label>
          <AmountInput id="adv-amount" value={amount} onChange={setAmount} placeholder="0,00" className={field} />
        </div>
        <div>
          <label htmlFor="adv-note" className={label}>Note <span className="font-medium normal-case text-mute">(facultatif)</span></label>
          <input id="adv-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={field} />
        </div>
      </div>
      <SheetFooter>
        {error && <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => closeRef.current?.()} className={ghost}>Annuler</button>
          <button type="button" disabled={busy || !cents} onClick={save} className={primary}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
        {advance && <button type="button" disabled={busy} onClick={remove} className="min-h-12 w-full rounded-full border-2 border-ink/15 bg-white text-base font-bold text-pink-deep disabled:opacity-50">🗑️ Supprimer cette avance</button>}
      </SheetFooter>
    </Sheet>
  );
}

// ------------------------------------------------------------------ le détail d'un jour
export function DaySheet({ day, onEditShift, onEditAdvance, onAddShift, onAddAdvance, onClose }: {
  day: DayRow;
  onEditShift: (s: Shift) => void;
  onEditAdvance: (a: Advance) => void;
  onAddShift: () => void;
  onAddAdvance: () => void;
  onClose: () => void;
}) {
  const closeRef = useRef<(() => void) | null>(null);
  return (
    <Sheet label={`Détail du ${formatDayShort(day.date)}`} onClose={onClose} closeRef={closeRef}>
      <p className="h-street text-2xl first-letter:uppercase">{formatDayShort(day.date)}</p>
      <ul className="mt-3 space-y-2">
        {day.shifts.map((s) => {
          const c = calcShift(s);
          return (
            <li key={s.id}>
              <button type="button" onClick={() => onEditShift(s)} className="w-full rounded-2xl border-2 border-line bg-white p-3 text-left">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[17px] font-extrabold tabular-nums">{formatClock(s.startAt)} → {formatClock(s.endAt)}</span>
                  <span className="text-[17px] font-extrabold tabular-nums text-pink-deep">{formatEuro(c.totalCents)}</span>
                </span>
                <span className="mt-0.5 block text-[13px] font-medium text-mute">
                  {formatHM(c.minutes)} · {formatEuro(c.hoursCents)} d&apos;heures · {s.deliveries} livraison{s.deliveries > 1 ? "s" : ""} ({formatEuro(c.bonusCents)}){s.breakMin ? ` · pause ${s.breakMin} min` : ""}
                </span>
                {s.note && <span className="mt-0.5 block text-[13px] text-ink/70">{s.note}</span>}
                <span className="mt-1 block text-xs font-bold text-pink-deep">✏️ Modifier ou supprimer</span>
              </button>
            </li>
          );
        })}
        {day.advances.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => onEditAdvance(a)} className="w-full rounded-2xl border-2 border-line bg-white p-3 text-left">
              <span className="flex items-center justify-between gap-2">
                <span className="text-[17px] font-extrabold">Avance</span>
                <span className="text-[17px] font-extrabold tabular-nums">− {formatEuro(a.amountCents)}</span>
              </span>
              {a.note && <span className="mt-0.5 block text-[13px] text-ink/70">{a.note}</span>}
              <span className="mt-1 block text-xs font-bold text-pink-deep">✏️ Modifier ou supprimer</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button type="button" onClick={onAddShift} className={primary}>+ Une saisie</button>
        <button type="button" onClick={onAddAdvance} className="min-h-12 rounded-full border-2 border-pink bg-white px-4 text-base font-extrabold text-pink-deep">+ Une avance</button>
      </div>
      <button type="button" onClick={() => closeRef.current?.()} className={`${ghost} mt-3 w-full`}>Fermer</button>
    </Sheet>
  );
}
