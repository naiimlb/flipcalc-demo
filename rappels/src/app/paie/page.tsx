"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, Plus, ReceiptText } from "lucide-react";
import { AdvanceSheet, DaySheet, ShiftSheet } from "@/components/PaySheets";
import { RollingNumber } from "@/components/RollingNumber";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Button, Card, EmptyState, IconButton, PageHeader, SectionTitle } from "@/components/ui";
import { formatEuro } from "@/lib/money";
import { addMonths, formatDayShort, formatHM, monthDays, monthLabel, monthOf, recapText, summarizeMonth, type Advance, type Shift } from "@/lib/pay";
import { fetchPay, PayError, type PayData } from "@/lib/pay-data";
import { dateKey, serviceDate } from "@/lib/service";
import { planningOf, useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";

type Sheet = { kind: "day"; date: string } | { kind: "shift"; date: string; shift?: Shift } | { kind: "advance"; date: string; advance?: Advance } | null;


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
        <PageHeader title="Ma paie" />
        <Alert tone="danger">Impossible de charger ta paie. Vérifie ta connexion et réessaie.</Alert>
        <Button variant="primary" className="mt-3" onClick={reload}>Réessayer</Button>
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
      showToast("Copié", "Le récapitulatif du mois est dans le presse-papiers.");
    } catch {
      showToast("Copie impossible", "Sélectionne le texte et copie-le à la main.");
    }
  }

  const row = (label: string, value: React.ReactNode, strong = false) => (
    <div className={`flex items-center justify-between gap-3 ${strong ? "border-t border-hairline pt-2" : ""}`}>
      <dt className={strong ? "text-body font-medium text-fg" : "text-body text-muted"}>{label}</dt>
      <dd className="tnum text-right text-body font-medium text-fg">{value}</dd>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Ma paie"
        subtitle="Estimation de tes heures, livraisons et avances"
        actions={
          <>
            <IconButton icon={ChevronLeft} label="Mois précédent" onClick={() => setMonth(addMonths(month, -1))} />
            <p className="min-w-36 text-center text-heading font-semibold text-fg first-letter:uppercase" aria-live="polite">{monthLabel(month)}</p>
            <IconButton icon={ChevronRight} label="Mois suivant" onClick={() => setMonth(addMonths(month, 1))} />
          </>
        }
      />

      {/* bandeau compact, visible quand on a défilé (collant : hauteur nulle, il flotte au-dessus du contenu) */}
      <div aria-hidden={!stuck} className="pointer-events-none sticky top-[max(env(safe-area-inset-top),0.5rem)] z-20 h-0 md:top-16">
        <p className={`flex items-center justify-between rounded-control border px-4 py-2 text-body font-medium transition-opacity duration-[var(--dur-base)] ${stuck ? "opacity-100" : "opacity-0"} ${negative ? "border-danger/40 bg-surface text-danger" : "border-accent bg-accent text-on-accent"}`}>
          <span>Reste à toucher</span>
          <span className="tnum">{formatEuro(sum.restCents)}</span>
        </p>
      </div>

      {rates.hourlyCents === 0 && (
        <div className="mb-4">
          <Alert tone="warn" title="Renseigne ton taux horaire" action={<Link href="/reglages" className="inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent-ink hover:underline">Régler</Link>}>
            Sans taux, le gain des heures vaut 0 €.
          </Alert>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        {/* résumé du mois : toujours en haut, mis à jour en direct */}
        <section ref={summaryRef} aria-label={`Résumé de ${monthLabel(month)}`} className={`space-y-3 transition-opacity duration-[var(--dur-base)] lg:sticky lg:top-20 ${ready ? "opacity-100" : "opacity-60"}`}>
          <Card>
            <p className="text-small text-muted">Reste à toucher ce mois</p>
            <p className={`tnum mt-1 text-display font-semibold ${negative ? "text-danger" : "text-accent-ink"}`} aria-live="polite">
              <RollingNumber text={formatEuro(sum.restCents)} />
            </p>
            {negative && <p className="mt-1 text-small text-danger">Avances supérieures à ton gain du mois.</p>}
            <dl className="mt-4 space-y-2">
              {row("Heures travaillées", formatHM(sum.minutes))}
              {row("Gain des heures", <RollingNumber text={formatEuro(sum.hoursCents)} />)}
              {row(`Livraisons (${sum.deliveries})`, <RollingNumber text={formatEuro(sum.bonusCents)} />)}
              {row("Total avant avances", <RollingNumber text={formatEuro(sum.grossCents)} />, true)}
              {row("Avances prises", <>− <RollingNumber text={formatEuro(sum.advancesCents)} /></>)}
            </dl>
            <p className="mt-3 text-small text-subtle">
              Taux : {formatEuro(rates.hourlyCents)}/h · prime : {formatEuro(rates.deliveryCents)} / livraison. <Link href="/reglages" className="inline-flex min-h-11 items-center text-accent-ink underline">Modifier</Link>
            </p>
          </Card>
          <div className="grid gap-2">
            <Button variant="primary" icon={Plus} full onClick={() => setSheet({ kind: "shift", date: today })}>Ajouter une journée</Button>
            <Button variant="secondary" icon={Plus} full onClick={() => setSheet({ kind: "advance", date: today })}>Avance</Button>
          </div>
        </section>

        {/* les jours du mois */}
        <div className="min-w-0">
          <SectionTitle>Les jours du mois</SectionTitle>
          {days.length === 0 ? (
            <EmptyState icon={ReceiptText} title="Aucune journée saisie ce mois-ci." text="Ajoute ta première journée avec le bouton « Ajouter une journée »." />
          ) : (
            <ul className="overflow-hidden rounded-card border border-hairline bg-surface">
              {days.map((d) => (
                <li key={d.date} className="border-b border-hairline last:border-b-0">
                  <button type="button" onClick={() => openDay(d.date)} className="flex min-h-16 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2" aria-label={`Détail du ${formatDayShort(d.date)}`}>
                    <span className="min-w-0">
                      <span className="block text-body font-medium text-fg first-letter:uppercase">{formatDayShort(d.date)}</span>
                      <span className="block text-small text-muted">
                        {d.shifts.length ? `${formatHM(d.minutes)} · ${d.deliveries} livraison${d.deliveries > 1 ? "s" : ""}` : "Avance seulement"}
                        {d.shifts.length > 1 ? ` · ${d.shifts.length} saisies` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      {d.shifts.length > 0 && <span className="tnum block text-body font-medium text-fg">{formatEuro(d.earnedCents)}</span>}
                      {d.advanceCents > 0 && <span className="tnum block text-small text-muted">avance − {formatEuro(d.advanceCents)}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <Button variant="secondary" icon={Copy} full className="mt-4 sm:w-auto" onClick={copy}>Copier le récapitulatif du mois</Button>
          <p className="mt-4 text-small text-subtle">Estimation indicative, ce n&apos;est pas une fiche de paie. Cotisations, majorations et heures supplémentaires ne sont pas calculées.</p>
        </div>
      </div>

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
        <div className="mt-4"><Alert tone="danger">{new PayError(typeof navigator !== "undefined" && !navigator.onLine).message}</Alert></div>
      )}
    </>
  );
}
