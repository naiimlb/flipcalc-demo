"use client";

import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { Alert, Button, ButtonLink, Card, CardHeader, inputClass } from "@/components/ui";
import { Lab } from "@/components/stock/bits";
import { AmountInput } from "@/components/NumInput";
import { formatEuro } from "@/lib/money";
import { DEFAULT_PAY, euroInputText, MAX_RATE_CENTS, parseEuroInput } from "@/lib/pay";
import { fetchRates, PayError, saveRates } from "@/lib/pay-data";
import { showToast } from "@/lib/toast";

const field = inputClass; // ≥ 16 px sur téléphone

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
      showToast("Réglages de paie enregistrés", "Les jours déjà saisis gardent leur ancien montant.");
    } catch (e) {
      setError(e instanceof PayError ? e.message : "Impossible d'enregistrer. Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Card as="section" id="paie">
      <CardHeader title="Ma paie" subtitle="Personnel : toi seul(e) vois ces montants." />
      <Lab htmlFor="pay-rate">Mon taux horaire (€/h)</Lab>
      <AmountInput id="pay-rate" value={hourly} onChange={setHourly} placeholder="0,00" className={field} />
      <Lab htmlFor="pay-bonus">Prime par livraison (€)</Lab>
      <AmountInput id="pay-bonus" value={bonus} onChange={setBonus} placeholder="1,00" className={field} />
      <p className="mt-2 text-small text-subtle">Si tu changes ces montants, les jours déjà saisis gardent l&apos;ancien taux : seuls les nouveaux jours utilisent le nouveau.</p>
      {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Button variant="primary" disabled={busy || !valid || !changed} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
        <ButtonLink href="/paie" variant="secondary" icon={Wallet}>Ouvrir ma paie</ButtonLink>
      </div>
    </Card>
  );
}
