"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { ErrorLine, Lab } from "@/components/stock/bits";
import { Alert, Button, Input } from "@/components/ui";
import { dateKey, formatMinutes, nextShift, parseDateKey, teamStartExt, type PlannedTask, type Team, serviceConfig } from "@/lib/service";
import type { Colleague } from "@/lib/sharing";
import { refreshStore, useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";
import { nextTeamMembers, sendTransfer } from "@/lib/transfers";

/**
 * « Transmettre au prochain caissier » : choisir un collègue de la prochaine équipe (Jour → équipe Soir du même jour,
 * Soir → équipe Jour du lendemain à 11h) ou « Toute la prochaine équipe », avec un petit message.
 */
export function TransferSheet({ tasks, date, team, onClose }: { tasks: PlannedTask[]; date: string; team: Team; onClose: () => void }) {
  const state = useAppState();
  const next = nextShift(team, parseDateKey(date));
  const targetDate = dateKey(next.date);
  const [members, setMembers] = useState<Colleague[] | null>(null);
  const [choice, setChoice] = useState<string>("team"); // "team" ou l'id d'un collègue
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<(() => void) | null>(null); // fermeture en douceur après l'envoi

  useEffect(() => {
    let off = false;
    nextTeamMembers(targetDate, next.team).then(
      (m) => !off && setMembers(m),
      () => !off && (setMembers([]), setError("Impossible de charger la prochaine équipe. Vérifie ta connexion.")),
    );
    return () => {
      off = true;
    };
  }, [targetDate, next.team]);

  const when = next.team === "soir" ? `ce soir, dès ${formatMinutes(teamStartExt("soir", state?.settings.handover ?? serviceConfig().handover))}` : `demain, dès ${formatMinutes(serviceConfig().open)}`;
  const label = next.team === "soir" ? "l'équipe Soir" : "l'équipe Jour";

  async function send() {
    setBusy(true);
    setError("");
    let ok = 0;
    let lastError = "";
    for (const p of tasks) {
      const r = await sendTransfer(p.task.id, date, choice === "team" ? [] : [choice], targetDate, next.team, message);
      if (r.ok) ok++;
      else lastError = r.error;
    }
    await refreshStore(true);
    setBusy(false);
    if (ok === 0) {
      setError(
        /personne dans la prochaine/i.test(lastError)
          ? `Personne n'est prévu dans ${label} d'après les plannings. Choisis un collègue précis, ou laisse tomber.`
          : /déjà transmise/i.test(lastError)
            ? "Cette tâche est déjà transmise."
            : "La transmission n'a pas été envoyée. Réessaie.",
      );
      return;
    }
    showToast("Transmise", ok > 1 ? `${ok} tâches envoyées à ${label}. Tu seras prévenu s'il y a un refus.` : `Envoyée à ${label}. Tu seras prévenu s'il y a un refus.`);
    if (closeRef.current) closeRef.current();
    else onClose();
  }

  const radio = (on: boolean) => `flex min-h-14 cursor-pointer items-center gap-3 rounded-control border px-4 transition-colors ${on ? "border-accent bg-accent-soft" : "border-hairline-strong bg-surface hover:bg-surface-2"}`;

  return (
    <Sheet label="Transmettre à la prochaine équipe" onClose={onClose} closeRef={closeRef}>
      <>
        <h2 className="text-title font-semibold text-fg">Transmettre</h2>
        <p className="mt-1 text-body font-medium text-fg">{tasks.length > 1 ? `${tasks.length} tâches` : tasks[0]?.task.title}</p>
        <p className="mt-0.5 text-small text-muted">À {label}, {when}.</p>

        <fieldset className="mt-4">
          <legend className="mb-2 text-small font-medium text-muted">À qui ?</legend>
          <div className="space-y-2">
            <label className={radio(choice === "team")}>
              <input type="radio" name="to" checked={choice === "team"} onChange={() => setChoice("team")} className="size-5 accent-[var(--color-accent)]" />
              <span className="text-body font-medium text-fg">Toute la prochaine équipe</span>
            </label>
            {members === null && <p className="text-small text-muted">Chargement…</p>}
            {members?.map((m) => (
              <label key={m.id} className={radio(choice === m.id)}>
                <input type="radio" name="to" checked={choice === m.id} onChange={() => setChoice(m.id)} className="size-5 accent-[var(--color-accent)]" />
                <span className="text-body font-medium text-fg">{m.prenom}</span>
              </label>
            ))}
            {members?.length === 0 && !error && <Alert tone="warn">Personne n&apos;a {label} dans son planning ce jour-là.</Alert>}
          </div>
        </fieldset>

        <Lab htmlFor="transfer-msg">Message <span className="text-subtle">(facultatif)</span></Lab>
        <Input id="transfer-msg" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={140} placeholder="Un petit mot pour la suite" />

        <ErrorLine text={error} />

        <SheetFooter>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => closeRef.current?.()}>Annuler</Button>
            <Button variant="primary" disabled={busy || members === null} onClick={send}>{busy ? "Envoi…" : "Transmettre"}</Button>
          </div>
        </SheetFooter>
      </>
    </Sheet>
  );
}
