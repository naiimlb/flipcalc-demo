"use client";

import Link from "next/link";
import { useState } from "react";
import { BellRing, Copy, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Alert, Badge, ButtonLink, Card, EmptyState, IconButton, IconLink } from "@/components/ui";
import { deleteMission, duplicateMission, MissionError, setMissionPaused } from "@/lib/mission-data";
import { missionReachWarning, missionScheduleLabel } from "@/lib/missions";
import { DAY_SHORT, TEAM_LABEL } from "@/lib/service";
import { useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";
import { useMissions } from "@/lib/use-missions";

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
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <p className="max-w-xl text-small text-muted">Des routines quotidiennes, par notification seulement. Le caissier ne les coche pas : pas de statut, pas de relance, pas de bilan.</p>
        <ButtonLink href="/missions/nouvelle" variant="primary" icon={Plus}>Créer une mission</ButtonLink>
      </div>

      {missions === null ? (
        failed ? <Alert tone="danger">Impossible de charger les missions. Vérifie ta connexion.</Alert> : <Card role="status" className="text-small text-muted">Chargement…</Card>
      ) : missions.length === 0 ? (
        <EmptyState icon={BellRing} title="Aucune mission pour l'instant" text="Crée une routine : « Tour de table », « Vérifier les sauces »…" />
      ) : (
        <ul className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">
          {missions.map((m, i) => {
            const warning = missionReachWarning(m, app?.settings.handover);
            return (
              <li key={m.id} style={i < 8 ? ({ "--i": i } as React.CSSProperties) : undefined} className={`flex flex-col gap-2 p-4 md:flex-row md:items-center md:gap-4 ${i < 8 ? "anim-item" : ""} ${m.paused ? "opacity-70" : ""}`}>
                <Link href={`/missions/${m.id}`} className="min-h-11 min-w-0 flex-1 py-0.5">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-body font-medium text-fg">{m.title}</span>
                    {m.paused && <Badge>En pause</Badge>}
                  </p>
                  <p className="mt-0.5 text-small text-muted">
                    {whenLabel(m.days)} · {TEAM_LABEL[m.team]} · {missionScheduleLabel(m)}
                  </p>
                  {warning && <p className="mt-1 text-small text-warn">{warning}</p>}
                </Link>
                <div className="-mx-2 flex shrink-0 items-center md:mx-0">
                  <IconLink icon={Pencil} label="Modifier" href={`/missions/${m.id}`} />
                  <IconButton icon={Copy} label="Dupliquer" disabled={busy === m.id} onClick={() => void act(m.id, () => duplicateMission(uid, m), "Mission dupliquée", "Tu peux maintenant modifier la copie.")} />
                  <IconButton
                    icon={m.paused ? Play : Pause}
                    label={m.paused ? "Reprendre" : "Pause"}
                    disabled={busy === m.id}
                    onClick={() => void act(m.id, () => setMissionPaused(m.id, !m.paused), m.paused ? "Mission reprise" : "Mission en pause", m.paused ? "Les rappels reprennent." : "Plus aucun rappel, rien n'est supprimé.")}
                  />
                  <IconButton
                    icon={Trash2}
                    label="Supprimer"
                    disabled={busy === m.id}
                    className="hover:!text-danger"
                    onClick={() => window.confirm(`Supprimer « ${m.title} » ?`) && void act(m.id, () => deleteMission(m.id), "Mission supprimée", "Plus aucun rappel.")}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
