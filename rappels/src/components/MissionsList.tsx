"use client";

import Link from "next/link";
import { useState } from "react";
import { deleteMission, duplicateMission, MissionError, setMissionPaused } from "@/lib/mission-data";
import { missionReachWarning, missionScheduleLabel } from "@/lib/missions";
import { DAY_SHORT, TEAM_LABEL } from "@/lib/service";
import { useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";
import { useMissions } from "@/lib/use-missions";

const small = "min-h-11 rounded-full border-2 border-line bg-white px-3 text-sm font-bold disabled:opacity-50";
const whenLabel = (days: number[]) => (days.length === 7 ? "tous les jours" : days.map((d) => DAY_SHORT[d]).join(" "));

/** Les missions (responsable) : créer, modifier, dupliquer, mettre en pause, supprimer. Aucune case : ce sont des rappels. */
export function MissionsList() {
  const app = useAppState();
  const { missions, failed, reload } = useMissions();
  const [busy, setBusy] = useState<string | null>(null);
  const uid = app?.profile.id ?? "";

  async function act(id: string, action: () => Promise<unknown>, title: string, sub: string) {
    setBusy(id);
    try {
      await action();
      showToast(title, sub);
      reload();
    } catch (e) {
      showToast("Pas enregistré", e instanceof MissionError ? e.message : "Réessaie dans un instant.");
    }
    setBusy(null);
  }

  return (
    <>
      <p className="mb-4 text-sm font-medium text-mute">
        Des routines quotidiennes, par notification seulement. Le caissier ne les coche pas : pas de statut, pas de relance, pas de bilan.
      </p>
      <Link href="/missions/nouvelle" className="mb-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-pink text-lg font-extrabold text-white shadow-pop">
        <span aria-hidden className="text-3xl font-light leading-none">+</span> Créer une mission
      </Link>

      {missions === null ? (
        <p className="rounded-3xl bg-white p-5 text-center text-sm font-semibold text-mute shadow-card" role="status">{failed ? "Impossible de charger les missions. Vérifie ta connexion (ou colle la migration SQL des missions)." : "Chargement…"}</p>
      ) : missions.length === 0 ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-card" role="status">
          <p className="text-lg font-extrabold leading-snug">Aucune mission pour l&apos;instant.</p>
          <p className="mt-1 text-[15px] font-medium text-mute">Crée une routine : « Tour de table », « Vérifier les sauces »…</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {missions.map((m, i) => {
            const warning = missionReachWarning(m, app?.settings.handover);
            return (
              <li key={m.id} style={i < 8 ? ({ "--i": i } as React.CSSProperties) : undefined} className={`rounded-3xl bg-white p-4 shadow-card ${i < 8 ? "anim-item" : ""} ${m.paused ? "opacity-70" : ""}`}>
                <Link href={`/missions/${m.id}`} className="block">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-extrabold text-pink-deep">🔔</span>
                    {m.paused && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-white">⏸️ En pause</span>}
                  </p>
                  <p className="text-[17px] font-bold leading-snug">{m.title}</p>
                  <p className="mt-0.5 text-[13px] font-medium text-mute">
                    {whenLabel(m.days)} · {TEAM_LABEL[m.team]} · {missionScheduleLabel(m)}
                  </p>
                  {warning && <p className="mt-1 text-[13px] font-semibold text-pink-deep">⚠️ {warning}</p>}
                </Link>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/missions/${m.id}`} className={`${small} inline-flex items-center`}>✏️ Modifier</Link>
                  <button type="button" disabled={busy === m.id} onClick={() => void act(m.id, () => duplicateMission(uid, m), "📄 Mission dupliquée", "Tu peux maintenant modifier la copie.")} className={small}>📄 Dupliquer</button>
                  <button type="button" disabled={busy === m.id} onClick={() => void act(m.id, () => setMissionPaused(m.id, !m.paused), m.paused ? "▶️ Mission reprise" : "⏸️ Mission en pause", m.paused ? "Les rappels reprennent." : "Plus aucun rappel, rien n'est supprimé.")} className={small}>{m.paused ? "▶️ Reprendre" : "⏸️ Pause"}</button>
                  <button
                    type="button"
                    disabled={busy === m.id}
                    onClick={() => window.confirm(`Supprimer « ${m.title} » ?`) && void act(m.id, () => deleteMission(m.id), "🗑️ Mission supprimée", "Plus aucun rappel.")}
                    className={`${small} text-pink-deep`}
                  >
                    🗑️ Supprimer
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
