"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Moon, Pencil, Plus, Trash2 } from "lucide-react";
import { AmountInput, IntInput } from "@/components/NumInput";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Confirm } from "@/components/stock/Confirm";
import { ErrorLine, Lab } from "@/components/stock/bits";
import { Alert, Button, CheckRow, Input, inputClass } from "@/components/ui";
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

const field = `${inputClass} block min-w-0 max-w-full appearance-none`;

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
  const [askDel, setAskDel] = useState(false);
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
      showToast("Journée enregistrée", `${formatHM(minutes)} · ${formatEuro(hours + prime)}`);
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!shift) return;
    setBusy(true);
    try {
      await deleteShift(uid, shift.id);
      showToast("Saisie supprimée", "Le mois est recalculé.");
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }

  const many = ranges.length > 1;
  return (
    <>
    <Sheet label={shift ? "Modifier la journée" : "Ajouter une journée"} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">{shift ? "Modifier la journée" : "Ajouter une journée"}</h2>
      <div className="mt-4 space-y-4">
        <div>
          <Lab htmlFor="pay-date">Date</Lab>
          <input id="pay-date" type="date" value={workDate} onChange={(e) => pickDate(e.target.value)} className={field} />
        </div>

        {ranges.map((r, i) => (
          <div key={r.key} className={many ? "space-y-3 rounded-card border border-hairline bg-surface-2/40 p-3" : "space-y-4"} data-testid="pay-range">
            {many && (
              <div className="flex min-h-control items-center justify-between">
                <p className="text-body font-medium text-fg">Plage {i + 1}</p>
                {i > 0 && (
                  <Button variant="ghost" onClick={() => removeRange(r.key)} aria-label={`Retirer la plage ${i + 1}`}>Retirer</Button>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <Lab htmlFor={`pay-start-${i}`}>Début</Lab>
                <input id={`pay-start-${i}`} type="time" value={r.start} onChange={(e) => { setTouched(true); patch(r.key, { start: e.target.value }); }} className={field} />
              </div>
              <div className="min-w-0">
                <Lab htmlFor={`pay-end-${i}`}>Fin</Lab>
                <input id={`pay-end-${i}`} type="time" value={r.end} onChange={(e) => { setTouched(true); patch(r.key, { end: e.target.value }); }} className={field} />
              </div>
            </div>
            {nextDay(i) && <p className="flex items-center gap-1.5 text-small text-muted"><Moon size={14} strokeWidth={1.5} aria-hidden /> Après minuit : la journée reste celle du début.</p>}
            <div>
              <Lab htmlFor={`pay-deliv-${i}`}>Livraisons{many ? ` (plage ${i + 1})` : ""}</Lab>
              <IntInput id={`pay-deliv-${i}`} value={r.deliveries} max={999} onChange={(n) => patch(r.key, { deliveries: n })} placeholder="0" className={`${field} text-center`} />
            </div>
            {i === 0 && (showBreak ? (
              <div>
                <Lab htmlFor="pay-break">Pause non payée (min)</Lab>
                <IntInput id="pay-break" value={breakMin} max={600} onChange={setBreakMin} placeholder="0" className={`${field} text-center`} />
                <Button variant="ghost" className="mt-1" onClick={() => { setBreakMin(0); setShowBreak(false); }}>Pas de pause</Button>
              </div>
            ) : (
              <Button variant="ghost" icon={Plus} onClick={() => setShowBreak(true)}>Ajouter une pause non payée</Button>
            ))}
          </div>
        ))}

        {ranges.length < MAX_RANGES && (
          <Button variant="secondary" icon={Plus} full onClick={addRange}>Ajouter une plage horaire</Button>
        )}
        {many === false && <p className="-mt-2 text-small text-subtle">Exemple : 8h–12h puis 20h–22h = deux plages.</p>}

        <div>
          <Lab htmlFor="pay-note">Note <span className="text-subtle">(facultatif)</span></Lab>
          <Input id="pay-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>

      {/* Calcul en direct */}
      <div role="status" aria-live="polite" className="mt-4 rounded-card border border-hairline bg-surface-2 p-3 text-body">
        {problem ? (
          <p className="font-medium text-danger">{problem}</p>
        ) : (
          <>
            {many && calc.map((c, i) => (
              <p key={ranges[i]!.key} className="flex justify-between text-small text-muted"><span>Plage {i + 1} · {ranges[i]!.start} → {ranges[i]!.end}</span><span className="tnum">{formatHM(c.mins)}</span></p>
            ))}
            <p className="flex justify-between font-medium text-fg"><span>Durée payée</span><span className="tnum">{formatHM(minutes)}</span></p>
            <p className="flex justify-between text-muted"><span>Heures ({formatEuro(rate)}/h)</span><span className="tnum text-fg">{formatEuro(hours)}</span></p>
            <p className="flex justify-between text-muted"><span>Livraisons ({deliveries} × {formatEuro(bonus)})</span><span className="tnum text-fg">{formatEuro(prime)}</span></p>
            <p className="mt-1 flex justify-between border-t border-hairline pt-1 text-heading font-semibold text-fg"><span>Total du jour</span><span className="tnum">{formatEuro(hours + prime)}</span></p>
          </>
        )}
      </div>
      {overlap && (
        <div className="mt-3">
          <Alert tone="warn">
            Cette saisie chevauche ta saisie du {formatDayShort(overlap.workDate)}, de {formatClock(overlap.startAt)} à {formatClock(overlap.endAt)}. Tu peux l&apos;enregistrer quand même.
          </Alert>
        </div>
      )}
      {!shift && rates.hourlyCents === 0 && (
        <div className="mt-3">
          <Alert tone="warn">
            Ton taux horaire n&apos;est pas renseigné : le gain des heures vaut 0 €. <Link href="/reglages" className="inline-flex min-h-11 items-center text-accent-ink underline">Le renseigner</Link>
          </Alert>
        </div>
      )}
      {differs && (
        <div className="mt-3">
          <CheckRow checked={useCurrent} onChange={setUseCurrent}>
            Utiliser mon taux actuel ({formatEuro(rates.hourlyCents)}/h) à la place de {formatEuro(shift!.rateCents)}/h
          </CheckRow>
        </div>
      )}
      <SheetFooter>
        <ErrorLine text={error} />
        {problem ? (
          <p className="text-small font-medium text-danger">{problem}</p>
        ) : (
          <p className="flex items-baseline justify-between text-heading font-semibold text-fg"><span>Total du jour</span><span className="tnum">{formatEuro(hours + prime)}</span></p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={() => closeRef.current?.()}>Annuler</Button>
          <Button variant="primary" disabled={busy || !!problem} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
        </div>
        {shift && (
          <Button variant="danger" icon={Trash2} full disabled={busy} onClick={() => setAskDel(true)}>Supprimer cette saisie</Button>
        )}
      </SheetFooter>
    </Sheet>
    {askDel && <Confirm danger title="Supprimer cette saisie ?" text="Le mois sera recalculé." yes="Supprimer" onYes={remove} onClose={() => setAskDel(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ une avance
export function AdvanceSheet({ uid, advance, date, onSaved, onClose }: { uid: string; advance?: Advance; date: string; onSaved: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [d, setD] = useState(advance?.date ?? date);
  const [amount, setAmount] = useState(advance ? euroInputText(advance.amountCents) : "");
  const [note, setNote] = useState(advance?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [askDel, setAskDel] = useState(false);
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
      showToast("Avance enregistrée", formatEuro(cents));
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }
  async function remove() {
    if (!advance) return;
    setBusy(true);
    try {
      await deleteAdvance(uid, advance.id);
      showToast("Avance supprimée", "Le reste à toucher est recalculé.");
      onSaved();
      closeRef.current?.();
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  }

  return (
    <>
    <Sheet label={advance ? "Modifier l'avance" : "Ajouter une avance"} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">{advance ? "Modifier l'avance" : "Ajouter une avance"}</h2>
      <div className="mt-4 space-y-4">
        <div>
          <Lab htmlFor="adv-date">Date</Lab>
          <input id="adv-date" type="date" value={d} onChange={(e) => setD(e.target.value)} className={field} />
        </div>
        <div>
          <Lab htmlFor="adv-amount">Montant (€)</Lab>
          <AmountInput id="adv-amount" value={amount} onChange={setAmount} placeholder="0,00" className={field} />
        </div>
        <div>
          <Lab htmlFor="adv-note">Note <span className="text-subtle">(facultatif)</span></Lab>
          <Input id="adv-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <SheetFooter>
        <ErrorLine text={error} />
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={() => closeRef.current?.()}>Annuler</Button>
          <Button variant="primary" disabled={busy || !cents} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
        </div>
        {advance && <Button variant="danger" icon={Trash2} full disabled={busy} onClick={() => setAskDel(true)}>Supprimer cette avance</Button>}
      </SheetFooter>
    </Sheet>
    {askDel && <Confirm danger title="Supprimer cette avance ?" text="Le reste à toucher sera recalculé." yes="Supprimer" onYes={remove} onClose={() => setAskDel(false)} />}
    </>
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
  const row = "w-full rounded-card border border-hairline bg-surface p-3 text-left transition-colors hover:bg-surface-2";
  return (
    <Sheet label={`Détail du ${formatDayShort(day.date)}`} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg first-letter:uppercase">{formatDayShort(day.date)}</h2>
      <ul className="mt-3 space-y-2">
        {day.shifts.map((s) => {
          const c = calcShift(s);
          return (
            <li key={s.id}>
              <button type="button" onClick={() => onEditShift(s)} className={row}>
                <span className="flex items-center justify-between gap-2">
                  <span className="tnum text-heading font-semibold text-fg">{formatClock(s.startAt)} → {formatClock(s.endAt)}</span>
                  <span className="tnum text-heading font-semibold text-accent-ink">{formatEuro(c.totalCents)}</span>
                </span>
                <span className="mt-0.5 block text-small text-muted">
                  {formatHM(c.minutes)} · {formatEuro(c.hoursCents)} d&apos;heures · {s.deliveries} livraison{s.deliveries > 1 ? "s" : ""} ({formatEuro(c.bonusCents)}){s.breakMin ? ` · pause ${s.breakMin} min` : ""}
                </span>
                {s.note && <span className="mt-0.5 block text-small text-subtle">{s.note}</span>}
                <span className="mt-1.5 flex items-center gap-1 text-caption text-muted"><Pencil size={12} strokeWidth={1.5} aria-hidden /> Modifier ou supprimer</span>
              </button>
            </li>
          );
        })}
        {day.advances.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => onEditAdvance(a)} className={row}>
              <span className="flex items-center justify-between gap-2">
                <span className="text-heading font-semibold text-fg">Avance</span>
                <span className="tnum text-heading font-semibold text-fg">− {formatEuro(a.amountCents)}</span>
              </span>
              {a.note && <span className="mt-0.5 block text-small text-subtle">{a.note}</span>}
              <span className="mt-1.5 flex items-center gap-1 text-caption text-muted"><Pencil size={12} strokeWidth={1.5} aria-hidden /> Modifier ou supprimer</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button variant="primary" icon={Plus} onClick={onAddShift}>Une saisie</Button>
        <Button variant="secondary" icon={Plus} onClick={onAddAdvance}>Une avance</Button>
      </div>
      <Button variant="ghost" full className="mt-3" onClick={() => closeRef.current?.()}>Fermer</Button>
    </Sheet>
  );
}
