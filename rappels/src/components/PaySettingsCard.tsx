"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AmountInput } from "@/components/NumInput";
import { formatEuro } from "@/lib/money";
import { DEFAULT_PAY, euroInputText, MAX_RATE_CENTS, parseEuroInput } from "@/lib/pay";
import { fetchRates, PayError, saveRates } from "@/lib/pay-data";
import { showToast } from "@/lib/toast";

const field = "min-h-12 w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold focus:border-pink"; // ≥ 16 px

/** Réglages de paie PERSONNELS (caissier comme responsable) : mon taux horaire et ma prime par livraison. */
export function PaySettingsCard({ uid }: { uid: string }) {
  const [hourly, setHourly] = useState("");
  const [bonus, setBonus] = useState(euroInputText(DEFAULT_PAY.deliveryCents));
  const [saved, setSaved] = useState<{ h: number; d: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetchRates(uid).then(
      (r) => {
        if (!alive) return;
        setHourly(euroInputText(r.hourlyCents));
        setBonus(euroInputText(r.deliveryCents));
        setSaved({ h: r.hourlyCents, d: r.deliveryCents });
      },
      () => alive && setError("Impossible de charger tes réglages de paie."),
    );
    return () => {
      alive = false;
    };
  }, [uid]);

  const h = hourly.trim() === "" ? 0 : parseEuroInput(hourly);
  const d = bonus.trim() === "" ? 0 : parseEuroInput(bonus);
  const valid = h !== null && d !== null;
  const changed = !saved || (valid && (h !== saved.h || d !== saved.d));

  async function save() {
    if (!valid) return setError(`Montants invalides (jusqu'à ${formatEuro(MAX_RATE_CENTS)}).`);
    setBusy(true);
    setError("");
    try {
      await saveRates({ hourlyCents: h, deliveryCents: d });
      setSaved({ h, d });
      showToast("✅ Réglages de paie enregistrés", "Les jours déjà saisis gardent leur ancien montant.");
    } catch (e) {
      setError(e instanceof PayError ? e.message : "Impossible d'enregistrer. Réessaie.");
    }
    setBusy(false);
  }

  return (
    <section id="paie" className="rounded-3xl bg-white p-4 shadow-card">
      <h2 className="h-street mb-3 text-xl">Ma paie</h2>
      <p className="mb-3 text-sm text-mute">Personnel : toi seul(e) vois ces montants.</p>
      <label htmlFor="pay-rate" className="mb-2 block text-sm font-semibold text-mute">Mon taux horaire (€/h)</label>
      <AmountInput id="pay-rate" value={hourly} onChange={setHourly} placeholder="0,00" className={field} />
      <label htmlFor="pay-bonus" className="mb-2 mt-4 block text-sm font-semibold text-mute">Prime par livraison (€)</label>
      <AmountInput id="pay-bonus" value={bonus} onChange={setBonus} placeholder="1,00" className={field} />
      <p className="mt-2 text-xs text-mute">Si tu changes ces montants, les jours déjà saisis gardent l&apos;ancien taux : seuls les nouveaux jours utilisent le nouveau.</p>
      {error && <p role="alert" className="mt-3 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}
      <button type="button" disabled={busy || !valid || !changed} onClick={save} className="mt-4 min-h-12 w-full rounded-full bg-pink text-base font-extrabold text-white shadow-pop disabled:opacity-40">
        {busy ? "Enregistrement…" : "Enregistrer"}
      </button>
      <Link href="/paie" className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">💶 Ouvrir ma paie</Link>
    </section>
  );
}
