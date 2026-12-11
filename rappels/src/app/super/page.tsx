"use client";

import { useCallback, useEffect, useState } from "react";
import { ErrorLine, field, ghostBtn, label, primaryBtn, Section } from "@/components/admin/ui";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
import { changeCode, fetchJournal, fetchMoi, journalText, leave, reloadTo, type JournalLine, type SuperMoi } from "@/lib/super-data";
import { showToast } from "@/lib/toast";

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Espace du super admin (page minimale de l'étape 12 : le vrai tableau de bord arrive à l'étape 13). */
export default function SuperPage() {
  const [moi, setMoi] = useState<SuperMoi | null>(null);
  const [journal, setJournal] = useState<JournalLine[]>([]);
  const [error, setError] = useState("");
  const [ancien, setAncien] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let alive = true;
    Promise.all([fetchMoi(), fetchJournal(20)]).then(
      ([m, j]) => alive && (setMoi(m), setJournal(j), setError("")),
      (e) => alive && setError(e instanceof Error ? e.message : "Impossible de charger."),
    );
    return () => {
      alive = false;
    };
  }, [version]);

  async function sortir() {
    setBusy(true);
    await leave();
    reloadTo("/connexion"); // rechargement complet : plus rien de la session en mémoire
  }
  async function save() {
    if (busy) return;
    setFormError("");
    setBusy(true);
    try {
      await changeCode(ancien, nouveau);
      setAncien("");
      setNouveau("");
      showToast("🔑 Code changé", "Le nouveau code est actif.");
      reload();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Impossible pour le moment.");
    }
    setBusy(false);
  }

  if (error && !moi) {
    return (
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">Session terminée</p>
        <p className="mt-2 text-sm text-mute">{error}</p>
        <button type="button" onClick={() => reloadTo("/connexion")} className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour à la connexion</button>
      </div>
    );
  }
  if (!moi) return <Skeleton />;

  return (
    <>
      <Header title="Super admin" />
      <div className="space-y-4">
        <Section title="Ta session" hint={`Elle se termine le ${fmt(moi.expireLe)} (${moi.sessionHeures} h maximum).`}>
          {moi.essaisRates > 0 ? (
            <p role="status" className="rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep">
              ⚠️ {moi.essaisRates} essai{moi.essaisRates > 1 ? "s" : ""} raté{moi.essaisRates > 1 ? "s" : ""} depuis ta dernière visite.
            </p>
          ) : (
            <p className="text-sm font-semibold text-mute">Aucun essai raté depuis ta dernière visite.</p>
          )}
          <button type="button" onClick={() => void sortir()} disabled={busy} className={`${ghostBtn} mt-3 w-full`}>Sortir</button>
        </Section>

        <Section title="Code d'accès" hint={`Bloqué ${moi.blocageMin} min après ${moi.essaisMax} essais ratés ; entrée fermée ${moi.globalFenetreMin} min après ${moi.globalMax} essais ratés au total.`}>
          {moi.codeCourt && (
            <p role="note" className="mb-3 rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep">
              ⚠️ Ton code est court : on peut le deviner. Choisis un code d&apos;au moins 6 caractères (idéalement une phrase).
            </p>
          )}
          <label htmlFor="sa-old" className={label}>Code actuel</label>
          <input id="sa-old" type="password" autoComplete="off" value={ancien} onChange={(e) => setAncien(e.target.value)} maxLength={64} className={field} />
          <label htmlFor="sa-new" className={label}>Nouveau code (4 à 64 caractères)</label>
          <input id="sa-new" type="password" autoComplete="off" value={nouveau} onChange={(e) => setNouveau(e.target.value)} maxLength={64} className={field} />
          <ErrorLine text={formError} />
          <button type="button" onClick={() => void save()} disabled={busy || !ancien || nouveau.length < 4} className={`${primaryBtn} mt-4`}>Changer le code</button>
        </Section>

        <Section title="Journal" hint="Les 20 dernières actions. Il ne peut être ni modifié ni effacé.">
          {journal.length === 0 ? (
            <p className="text-sm text-mute">Rien pour le moment.</p>
          ) : (
            <ul className="divide-y divide-line">
              {journal.map((l) => (
                <li key={l.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="font-semibold">{journalText(l)}</span>
                  <span className="shrink-0 text-xs text-mute">{fmt(l.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
