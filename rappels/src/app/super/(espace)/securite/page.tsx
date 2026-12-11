"use client";

import { useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { fmtDateTime, SessionEnded, useLoad } from "@/components/super/bits";
import { Alert, Button, Card, CardHeader, Field, Input, PageHeader } from "@/components/ui";
import { changeCode, fetchJournal, fetchMoi, journalText } from "@/lib/super-data";
import { showToast } from "@/lib/toast";

/** Sécurité du super admin : session, code d'accès (modifiable) et journal de toutes les actions. */
export default function SecuritePage() {
  const { data, error, reload } = useLoad(async () => ({ moi: await fetchMoi(), journal: await fetchJournal(100) }));
  const [ancien, setAncien] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  async function save() {
    if (busy) return;
    setFormError("");
    setBusy(true);
    try {
      await changeCode(ancien, nouveau);
      setAncien("");
      setNouveau("");
      showToast("Code changé", "Le nouveau code est actif.");
      reload();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Impossible pour le moment.");
    }
    setBusy(false);
  }

  if (!data) return error ? <SessionEnded message={error} /> : <Skeleton />;
  const { moi, journal } = data;

  return (
    <>
      <PageHeader title="Sécurité et journal" subtitle="Ta session, ton code d'accès et la trace de chaque action." />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Ta session" subtitle={`Elle se termine le ${fmtDateTime(moi.expireLe)} (${moi.sessionHeures} h au maximum). « Sortir » la coupe tout de suite, côté base.`} />
            {moi.essaisRates > 0 ? (
              <Alert tone="warn">{moi.essaisRates} essai{moi.essaisRates > 1 ? "s" : ""} raté{moi.essaisRates > 1 ? "s" : ""} depuis ta dernière visite.</Alert>
            ) : (
              <p className="text-small text-muted">Aucun essai raté depuis ta dernière visite.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Code d'accès" subtitle={`Bloqué ${moi.blocageMin} min après ${moi.essaisMax} essais ratés ; entrée fermée ${moi.globalFenetreMin} min après ${moi.globalMax} essais ratés au total.`} />
            {moi.codeCourt && <div className="mb-3"><Alert tone="warn">Ton code est court : on peut le deviner. Choisis un code d&apos;au moins 6 caractères (idéalement une phrase).</Alert></div>}
            <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-3">
              <Field label="Code actuel">{(id) => <Input id={id} type="password" autoComplete="off" value={ancien} onChange={(e) => setAncien(e.target.value)} maxLength={64} />}</Field>
              <Field label="Nouveau code (4 à 64 caractères)" error={formError}>{(id) => <Input id={id} type="password" autoComplete="off" value={nouveau} onChange={(e) => setNouveau(e.target.value)} maxLength={64} />}</Field>
              <Button type="submit" variant="primary" full disabled={busy || !ancien || nouveau.length < 4}>Changer le code</Button>
            </form>
          </Card>
        </div>

        <Card>
          <CardHeader title="Journal" subtitle="Les 100 dernières actions. Il ne peut être ni modifié ni effacé." />
          {journal.length === 0 ? (
            <p className="text-small text-muted">Rien pour le moment.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {journal.map((l) => (
                <li key={l.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0 break-words text-small text-fg">{journalText(l)}</span>
                  <span className="tnum shrink-0 text-caption text-subtle">{fmtDateTime(l.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
