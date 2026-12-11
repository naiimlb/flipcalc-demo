"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Minus, Plus, RotateCcw } from "lucide-react";
import { AmountInput, IntInput } from "@/components/NumInput";
import { FlashOnChange, RollingNumber } from "@/components/RollingNumber";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { Alert, Button, Card, CardHeader, Icon, inputClass, PageHeader } from "@/components/ui";
import { cashTotals, computeGap, formatDenomination, formatEuro, plural, toCents } from "@/lib/money";
import { useAppState } from "@/lib/store";

// Comptage guidé : tous les calculs sont faits par le code, en centimes (src/lib/money.ts). Aucun arrondi.
const BILLS = [20000, 10000, 5000, 2000, 1000, 500]; // 200 € → 5 € (le 500 € est masqué par défaut)
const BILL_500 = 50000;
const COINS = [200, 100, 50, 20, 10, 5, 2, 1]; // 2 € → 0,01 €

type Saved = { q: Record<string, number>; fond: string; attendu: string; show500: boolean };
const storageKey = (uid: string) => `hb-caisse:${uid}`;

/** Dernier comptage de CET utilisateur (gardé sur ce téléphone pour ne rien perdre en quittant l'écran). */
function loadSaved(uid: string): Saved {
  try {
    const d = JSON.parse(localStorage.getItem(storageKey(uid)) ?? "null") as Partial<Saved> | null;
    if (d && typeof d === "object") {
      const q: Record<string, number> = {};
      for (const [k, v] of Object.entries(d.q ?? {})) if (Number.isInteger(v) && v > 0 && v <= 9999) q[k] = v;
      return { q, fond: typeof d.fond === "string" ? d.fond : "", attendu: typeof d.attendu === "string" ? d.attendu : "", show500: d.show500 === true };
    }
  } catch {
    /* données illisibles : on repart de zéro */
  }
  return { q: {}, fond: "", attendu: "", show500: false };
}

export default function CashCountPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  return <CashCounter uid={state.profile.id} />;
}

function CashCounter({ uid }: { uid: string }) {
  const [saved] = useState(() => loadSaved(uid));
  const [qty, setQty] = useState<Record<string, number>>(saved.q);
  const [fondRaw, setFondRaw] = useState(saved.fond);
  const [attenduRaw, setAttenduRaw] = useState(saved.attendu);
  const [show500, setShow500] = useState(saved.show500);
  const [askReset, setAskReset] = useState(false);
  // Hauteur réelle du bloc de totaux fixé en bas : la marge de la page s'adapte, rien n'est jamais caché dessous.
  const totalsRef = useRef<HTMLDivElement>(null);
  const [totalsH, setTotalsH] = useState(230);
  useEffect(() => {
    const el = totalsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTotalsH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(uid), JSON.stringify({ q: qty, fond: fondRaw, attendu: attenduRaw, show500 } satisfies Saved));
    } catch {
      /* stockage plein ou indisponible : sans gravité */
    }
  }, [uid, qty, fondRaw, attenduRaw, show500]);

  const get = (d: number) => qty[d] ?? 0;
  const setQuantity = (d: number, n: number) => setQty((q) => ({ ...q, [d]: Math.max(0, Math.min(9999, n)) }));
  const { bills, coins, total } = cashTotals(Object.entries(qty).map(([d, quantity]) => ({ denomination: Number(d), quantity })));

  const fondText = fondRaw.trim();
  const attenduText = attenduRaw.trim();
  const fond = fondText ? toCents(fondText) : null;
  const attendu = attenduText ? toCents(attenduText) : null;
  const recette = total - (fond ?? 0);
  const gap = attendu !== null ? computeGap(recette, attendu) : null;
  const bills500 = show500 || get(BILL_500) > 0;

  function reset() {
    setQty({});
    setFondRaw("");
    setAttenduRaw("");
  }

  // Les boutons + / − ne retirent pas le focus d'une case : le clavier reste ouvert.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  const stepBtn = "inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-hairline-strong bg-surface text-fg transition-colors hover:bg-surface-2 active:bg-surface-2";
  const row = (d: number) => {
    const q = get(d);
    return (
      <li key={d} className="relative flex items-center gap-2 py-1.5">
        <FlashOnChange value={q} />
        <span className="tnum w-[4.25rem] shrink-0 text-heading font-semibold text-fg">{formatDenomination(d)}</span>
        <button type="button" aria-label={`Moins un ${formatDenomination(d)}`} onMouseDown={keepFocus} onClick={() => setQuantity(d, q - 1)} className={stepBtn}><Icon icon={Minus} /></button>
        <IntInput
          aria-label={`Quantité de ${formatDenomination(d)}`}
          value={q}
          placeholder="0"
          onChange={(n) => setQuantity(d, n)}
          className={`${inputClass} !w-16 !min-h-11 !px-1 text-center font-medium tnum`}
        />
        <button type="button" aria-label={`Plus un ${formatDenomination(d)}`} onMouseDown={keepFocus} onClick={() => setQuantity(d, q + 1)} className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-accent text-on-accent transition-colors hover:brightness-110"><Icon icon={Plus} /></button>
        <span className={`tnum ml-auto min-w-0 text-right text-small leading-tight ${q ? "text-fg" : "text-subtle"}`}>
          {q > 0 ? `${q} × ${formatDenomination(d)} = ${formatEuro(d * q)}` : "0,00 €"}
        </span>
      </li>
    );
  };

  const fieldCls = `${inputClass} min-w-0 flex-1 font-medium`;

  return (
    <>
      <PageHeader title="Compter la caisse" subtitle="Le comptage reste sur ce téléphone jusqu'à la remise à zéro." />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0 space-y-4">
          <Card as="section">
            <CardHeader
              title="Billets"
              action={
                <Button variant="secondary" aria-pressed={bills500} disabled={get(BILL_500) > 0} onClick={() => setShow500((v) => !v)}>
                  {bills500 ? "Masquer le 500 €" : "Afficher le 500 €"}
                </Button>
              }
            />
            <ul className="divide-y divide-hairline">{(bills500 ? [BILL_500, ...BILLS] : BILLS).map(row)}</ul>
          </Card>

          <Card as="section">
            <CardHeader title="Pièces" />
            <ul className="divide-y divide-hairline">{COINS.map(row)}</ul>
          </Card>

          <Card as="section">
            <CardHeader title="Fond de caisse et ticket Z" subtitle="Optionnel : le fond de caisse est déduit du total pour obtenir la recette." />
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <label htmlFor="fond" className="w-28 shrink-0 text-small font-medium leading-tight text-muted">Fond de caisse (€)</label>
                <AmountInput id="fond" value={fondRaw} onChange={setFondRaw} placeholder="150,00" className={fieldCls} />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="attendu" className="w-28 shrink-0 text-small font-medium leading-tight text-muted">Montant attendu (€)</label>
                <AmountInput id="attendu" value={attenduRaw} onChange={setAttenduRaw} placeholder="ticket Z, espèces" className={fieldCls} />
              </div>
              {((fondText && fond === null) || (attenduText && attendu === null)) && (
                <Alert tone="danger">Montant illisible : écris par exemple 250,50</Alert>
              )}
            </div>
          </Card>

          <Button variant="secondary" icon={RotateCcw} full className="sm:w-auto" onClick={() => setAskReset(true)}>Tout remettre à zéro</Button>
        </div>

        {/* marge = hauteur du bloc de totaux + barre de navigation : tout reste accessible en défilant (sous 1024 px, le bloc est fixé en bas) */}
        <div aria-hidden className="lg:hidden" style={{ height: `calc(${totalsH}px + 3.5rem + max(env(safe-area-inset-bottom), 0.5rem) + 1.5rem)` }} />

        <div ref={totalsRef} data-kb-totals="" className="kb-totals">
          <div className="mx-auto max-w-xl px-3 pb-2 lg:max-w-none lg:p-0">
            <div className="rounded-card border border-accent bg-surface p-3 md:p-4" aria-label="Résumé du comptage">
              {/* clavier ouvert : une seule ligne, pour laisser la place aux cases */}
              <div className="kb-compact items-end justify-between gap-3" aria-live="polite">
                <p className="text-small leading-tight text-muted">
                  Billets <RollingNumber text={formatEuro(bills.total)} /><br />Pièces <RollingNumber text={formatEuro(coins.total)} />
                </p>
                <p className="tnum text-stat font-semibold text-accent-ink"><RollingNumber text={formatEuro(total)} /></p>
              </div>
              <dl className="kb-full grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-body">
                <dt className="text-muted">Total billets</dt>
                <dd className="tnum text-right font-medium text-fg"><RollingNumber text={formatEuro(bills.total)} /> <span className="text-small font-normal text-subtle">· {plural(bills.count, "billet")}</span></dd>
                <dt className="text-muted">Total pièces</dt>
                <dd className="tnum text-right font-medium text-fg"><RollingNumber text={formatEuro(coins.total)} /> <span className="text-small font-normal text-subtle">· {plural(coins.count, "pièce")}</span></dd>
              </dl>
              <div className="kb-full mt-1 flex items-end justify-between border-t border-hairline pt-1">
                <p className="text-small text-muted">Total caisse</p>
                <p className="tnum text-stat font-semibold text-accent-ink" aria-live="polite"><RollingNumber text={formatEuro(total)} /></p>
              </div>
              {fond !== null && fond > 0 && (
                <p className="kb-full tnum text-right text-small text-muted">
                  − fond {formatEuro(fond)} = <span className="font-medium text-fg">recette {formatEuro(recette)}</span>
                </p>
              )}
              {gap && (
                <div
                  role="status"
                  className={`kb-full mt-2 flex items-start gap-2 rounded-control border px-3 py-2 text-body font-medium ${
                    gap.kind === "exact"
                      ? "border-ok/30 bg-ok/10 text-ok"
                      : gap.kind === "shortage"
                        ? "border-danger/30 bg-danger/10 text-danger"
                        : "border-warn/30 bg-warn/10 text-warn"
                  }`}
                >
                  <Icon icon={gap.kind === "exact" ? Check : gap.kind === "shortage" ? ArrowDown : ArrowUp} className="mt-0.5" />
                  <span>
                    {gap.text}
                    <span className="ml-1 text-small font-normal text-muted">(recette {formatEuro(recette)} · attendu {formatEuro(attendu ?? 0)})</span>
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {askReset && (
        <Confirm danger title="Tout remettre à zéro ?" text="Le comptage en cours sera effacé." yes="Remettre à zéro" onYes={reset} onClose={() => setAskReset(false)} />
      )}
    </>
  );
}
