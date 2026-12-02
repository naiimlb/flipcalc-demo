"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Header } from "@/components/Header";
import { AdvanceSheet, DaySheet, ShiftSheet } from "@/components/PaySheets";
import { RollingNumber } from "@/components/RollingNumber";
import { Skeleton } from "@/components/Skeleton";
import { formatEuro } from "@/lib/money";
import { addMonths, formatDayShort, formatHM, monthDays, monthLabel, monthOf, recapText, summarizeMonth, type Advance, type Shift } from "@/lib/pay";
import { fetchPay, PayError, type PayData } from "@/lib/pay-data";
import { dateKey, serviceDate } from "@/lib/service";
import { planningOf, useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";

type Sheet = { kind: "day"; date: string } | { kind: "shift"; date: string; shift?: Shift } | { kind: "advance"; date: string; advance?: Advance } | null;

const nav = "flex size-12 items-center justify-center rounded-full bg-white text-xl font-extrabold shadow-card";

/**
 * « Ma paie » : MES heures, MES livraisons, MES avances. Strictement personnel (même pour le responsable) : la base ne renvoie
 * que mes lignes. Estimation indicative, pas une fiche de paie.
 */
export default function PayPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  return <Pay uid={state.profile.id} />;
}

function Pay({ uid }: { uid: string }) {
  const state = useAppState()!;
  const today = dateKey(serviceDate(new Date()));
  const [month, setMonth] = useState(() => monthOf(today));
  const [data, setData] = useState<PayData | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [stuck, setStuck] = useState(false);
  const summaryRef = useRef<HTMLElement>(null);

  // Chargement du mois affiché (mes lignes seulement), rechargé après chaque enregistrement.
  useEffect(() => {
    let alive = true;
    fetchPay(uid, month).then(
      (d) => {
        if (!alive) return;
        setData(d);
        setLoadedFor(month);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [uid, month, tick]);

  // Bandeau « reste à toucher » compact : il apparaît quand le bloc du haut sort de l'écran.
  useEffect(() => {
    const el = summaryRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setStuck(!!e && !e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [data]);

  const shifts = useMemo(() => data?.shifts ?? [], [data]);
  const advances = useMemo(() => data?.advances ?? [], [data]);
  const sum = useMemo(() => summarizeMonth(shifts, advances, month), [shifts, advances, month]);
  const days = useMemo(() => monthDays(shifts, advances, month), [shifts, advances, month]);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  if (failed && !data) {
    return (
      <>
        <Header title="Ma paie" />
        <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">Impossible de charger ta paie. Vérifie ta connexion et réessaie.</p>
        <button type="button" onClick={reload} className="mt-3 min-h-12 rounded-full bg-pink px-6 font-extrabold text-white">Réessayer</button>
      </>
    );
  }
  if (!data) return <Skeleton />;

  const ready = loadedFor === month; // pendant un changement de mois, on garde l'affichage précédent un instant
  const rates = data.rates;
  const negative = sum.restCents < 0;
  const planning = planningOf(state);
  const openDay = (date: string) => setSheet({ kind: "day", date });
  const day = sheet?.kind === "day" ? days.find((d) => d.date === sheet.date) : undefined;

  async function copy() {
    try {
      await navigator.clipboard.writeText(recapText(month, shifts, advances, rates));
      showToast("📋 Copié", "Le récapitulatif du mois est dans le presse-papiers.");
    } catch {
      showToast("⚠️ Copie impossible", "Sélectionne le texte et copie-le à la main.");
    }
  }

  return (
    <>
      <Header title="Ma paie" />

      {/* mois précédent / suivant */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <button type="button" aria-label="Mois précédent" className={nav} onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <p className="text-center text-[17px] font-extrabold first-letter:uppercase" aria-live="polite">{monthLabel(month)}</p>
        <button type="button" aria-label="Mois suivant" className={nav} onClick={() => setMonth(addMonths(month, 1))}>›</button>
      </div>

      {/* bandeau compact, visible quand on a défilé */}
      <div
        aria-hidden={!stuck}
        className={`pointer-events-none fixed inset-x-0 z-30 mx-auto max-w-[430px] px-4 transition-opacity duration-[var(--dur-base)] ${stuck ? "opacity-100" : "opacity-0"}`}
        style={{ top: "max(env(safe-area-inset-top), 0.5rem)" }}
      >
        <p className={`flex items-center justify-between rounded-full px-4 py-2 text-sm font-extrabold shadow-card ${negative ? "bg-ink text-white" : "bg-pink text-white"}`}>
          <span>Reste à toucher</span>
          <span className="tabular-nums">{formatEuro(sum.restCents)}</span>
        </p>
      </div>

      {rates.hourlyCents === 0 && (
        <Link href="/reglages" className="mb-4 block rounded-3xl bg-pink-soft p-4">
          <p className="text-[15px] font-extrabold text-pink-deep">💶 Renseigne ton taux horaire</p>
          <p className="mt-0.5 text-[13px] text-ink/80">Sans taux, le gain des heures vaut 0 €. Touche pour le régler.</p>
        </Link>
      )}

      {/* résumé du mois : toujours en haut, mis à jour en direct */}
      <section ref={summaryRef} aria-label={`Résumé de ${monthLabel(month)}`} className={`mb-4 rounded-3xl bg-white p-4 shadow-card transition-opacity duration-[var(--dur-base)] ${ready ? "opacity-100" : "opacity-60"}`}>
        <dl className="space-y-1.5 text-[15px]">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-bold text-mute">Heures travaillées</dt>
            <dd className="text-right font-extrabold tabular-nums">{formatHM(sum.minutes)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-bold text-mute">Gain des heures</dt>
            <dd className="text-right font-extrabold tabular-nums"><RollingNumber text={formatEuro(sum.hoursCents)} /></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-bold text-mute">Livraisons <span className="font-semibold">({sum.deliveries})</span></dt>
            <dd className="text-right font-extrabold tabular-nums"><RollingNumber text={formatEuro(sum.bonusCents)} /></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t-2 border-line pt-1.5">
            <dt className="font-extrabold">Total avant avances</dt>
            <dd className="text-right font-extrabold tabular-nums"><RollingNumber text={formatEuro(sum.grossCents)} /></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-bold text-mute">Avances prises</dt>
            <dd className="text-right font-extrabold tabular-nums">− <RollingNumber text={formatEuro(sum.advancesCents)} /></dd>
          </div>
        </dl>
        <div className={`mt-3 rounded-2xl p-3 ${negative ? "bg-ink text-white" : "bg-pink-soft"}`}>
          <p className={`text-xs font-extrabold uppercase tracking-wide ${negative ? "text-white/80" : "text-pink-deep"}`}>Reste à toucher ce mois</p>
          <p className={`h-street mt-1 text-4xl ${negative ? "text-white" : "text-pink"}`} aria-live="polite">
            <RollingNumber text={formatEuro(sum.restCents)} />
          </p>
          {negative && <p className="mt-1 text-sm font-bold">⚠️ Avances supérieures à ton gain du mois.</p>}
        </div>
        <p className="mt-2 text-xs text-mute">
          Taux : {formatEuro(rates.hourlyCents)}/h · prime : {formatEuro(rates.deliveryCents)} / livraison. <Link href="/reglages" className="font-bold text-pink-deep underline">Modifier</Link>
        </p>
      </section>

      <div className="mb-5 grid grid-cols-2 gap-3">
        <button type="button" onClick={() => setSheet({ kind: "shift", date: today })} className="min-h-14 rounded-full bg-pink text-base font-extrabold text-white shadow-pop">+ Ajouter une journée</button>
        <button type="button" onClick={() => setSheet({ kind: "advance", date: today })} className="min-h-14 rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">+ Avance</button>
      </div>

      {/* les jours du mois */}
      {days.length === 0 ? (
        <div role="status" className="rounded-3xl bg-white p-6 text-center shadow-card">
          <p className="text-lg font-extrabold leading-snug">Aucune journée saisie ce mois-ci.</p>
          <p className="mt-1 text-[15px] font-medium text-mute">Appuie sur + pour ajouter ta première journée.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {days.map((d) => (
            <li key={d.date}>
              <button type="button" onClick={() => openDay(d.date)} className="flex min-h-16 w-full items-center justify-between gap-3 rounded-3xl bg-white p-3 text-left shadow-card" aria-label={`Détail du ${formatDayShort(d.date)}`}>
                <span className="min-w-0">
                  <span className="block text-[17px] font-extrabold first-letter:uppercase">{formatDayShort(d.date)}</span>
                  <span className="block text-[13px] font-medium text-mute">
                    {d.shifts.length ? `${formatHM(d.minutes)} · ${d.deliveries} livraison${d.deliveries > 1 ? "s" : ""}` : "Avance seulement"}
                    {d.shifts.length > 1 ? ` · ${d.shifts.length} saisies` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  {d.shifts.length > 0 && <span className="block text-[17px] font-extrabold tabular-nums text-pink-deep">{formatEuro(d.earnedCents)}</span>}
                  {d.advanceCents > 0 && <span className="block text-[13px] font-bold tabular-nums text-ink">avance − {formatEuro(d.advanceCents)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" onClick={copy} className="mt-5 min-h-12 w-full rounded-full border-2 border-line bg-white text-base font-bold">📋 Copier le récapitulatif du mois</button>
      <p className="mt-4 text-center text-xs text-mute">Estimation indicative, ce n&apos;est pas une fiche de paie. Cotisations, majorations et heures supplémentaires ne sont pas calculées.</p>

      {sheet?.kind === "day" && day && (
        <DaySheet
          key={`day-${sheet.date}`}
          day={day}
          onClose={() => setSheet(null)}
          onEditShift={(s) => setSheet({ kind: "shift", date: s.workDate, shift: s })}
          onEditAdvance={(a) => setSheet({ kind: "advance", date: a.date, advance: a })}
          onAddShift={() => setSheet({ kind: "shift", date: sheet.date })}
          onAddAdvance={() => setSheet({ kind: "advance", date: sheet.date })}
        />
      )}
      {sheet?.kind === "shift" && (
        <ShiftSheet
          key={`shift-${sheet.shift?.id ?? sheet.date}`}
          uid={uid}
          shift={sheet.shift}
          date={sheet.date}
          rates={rates}
          shifts={shifts}
          planning={planning}
          handover={state.settings.handover}
          onSaved={() => {
            const d = sheet.shift?.workDate ?? sheet.date;
            reload();
            if (monthOf(d) !== month) setMonth(monthOf(d)); // la saisie est dans un autre mois : on l'affiche
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === "advance" && (
        <AdvanceSheet
          key={`advance-${sheet.advance?.id ?? sheet.date}`}
          uid={uid}
          advance={sheet.advance}
          date={sheet.date}
          onSaved={reload}
          onClose={() => setSheet(null)}
        />
      )}
      {failed && data && (
        <p role="alert" className="mt-4 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{new PayError(typeof navigator !== "undefined" && !navigator.onLine).message}</p>
      )}
    </>
  );
}
