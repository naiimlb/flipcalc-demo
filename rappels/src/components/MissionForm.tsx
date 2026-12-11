"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, Clock, Copy, Moon, Pause, Play, Plus, Repeat, Sun, Trash2, X } from "lucide-react";
import { IntInput } from "@/components/NumInput";
import { TimeSelect } from "@/components/TimeSelect";
import { Alert, BackLink, Button, Chip, ChoiceRow, FormBlock, IconButton, Input, inputClass, Textarea } from "@/components/ui";
import { deleteMission, duplicateMission, insertMission, MissionError, setMissionPaused, updateMission } from "@/lib/mission-data";
import { describeMission, MAX_MISSION_TIMES, MISSION_EVERY, missionReachWarning, validateMission, type Mission, type MissionMode } from "@/lib/missions";
import { DAY_LETTERS, DAY_LONG, TEAM_LABEL, formatTime, type TeamPref, serviceConfig, suggestTime } from "@/lib/service";
import { useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";

const TEAMS: TeamPref[] = ["jour", "soir", "both"];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const numCls = `${inputClass} !w-24 text-center tnum`;
const back = "/taches?v=missions";

/**
 * Formulaire de mission — réservé au RESPONSABLE (la base refuse toute création / modification venant d'un caissier).
 * Une mission est une routine quotidienne : titre, consignes, jours, équipe, et la programmation des rappels
 * (horaires fixes, ou toutes les X minutes entre un début et une fin). Elle ne se coche pas.
 */
export function MissionForm({ initial }: { initial?: Mission }) {
  const router = useRouter();
  const app = useAppState();
  const editing = !!initial;
  const uid = app?.profile.id ?? "";
  const handover = app?.settings.handover ?? serviceConfig().handover;

  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [days, setDays] = useState<number[]>(initial?.days ?? ALL_DAYS);
  const [team, setTeam] = useState<TeamPref>(initial?.team ?? "both");
  const [mode, setMode] = useState<MissionMode>(initial?.mode ?? "times");
  const [times, setTimes] = useState<string[]>(initial?.times.length ? initial.times : [suggestTime(60)]);
  const [every, setEvery] = useState(initial?.everyMin ?? 30);
  const [custom, setCustom] = useState(!!initial?.everyMin && !(MISSION_EVERY as readonly number[]).includes(initial.everyMin));
  const [startTime, setStartTime] = useState(initial?.startTime ?? suggestTime(60));
  const [endTime, setEndTime] = useState(initial?.endTime ?? suggestTime(420));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const draft: Mission = {
    id: initial?.id ?? "nouvelle",
    title: title.trim(),
    ...(description.trim() ? { description: description.trim() } : {}),
    days: [...days].sort((a, b) => a - b),
    team,
    mode,
    times: mode === "times" ? times : [],
    ...(mode === "interval" ? { everyMin: every, startTime, endTime } : {}),
    paused: initial?.paused ?? false,
  };
  const problem = validateMission(draft);
  const warning = problem ? null : missionReachWarning(draft, handover);
  const toggleDay = (d: number) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));
  const setTimeAt = (i: number, v: string) => setTimes((cur) => cur.map((t, j) => (j === i ? v : t)));

  async function run(action: () => Promise<unknown>, done: string, sub: string) {
    setBusy(true);
    setError("");
    try {
      await action();
      showToast(done, sub);
      router.push(back);
    } catch (e) {
      setError(e instanceof MissionError ? e.message : "Impossible d'enregistrer. Réessaie.");
      setBusy(false);
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return setError(problem);
    void run(() => (editing ? updateMission(draft) : insertMission(uid, draft)), editing ? "Mission modifiée" : "Mission créée", "Les rappels suivent le planning des caissiers.");
  }
  function remove() {
    if (!initial || !window.confirm(`Supprimer « ${initial.title} » ?`)) return;
    void run(() => deleteMission(initial.id), "Mission supprimée", "Plus aucun rappel.");
  }
  function duplicate() {
    if (!initial) return;
    void run(() => duplicateMission(uid, initial), "Mission dupliquée", "Tu peux maintenant modifier la copie.");
  }
  function togglePause() {
    if (!initial) return;
    void run(() => setMissionPaused(initial.id, !initial.paused), initial.paused ? "Mission reprise" : "Mission en pause", initial.paused ? "Les rappels reprennent." : "Plus aucun rappel, rien n'est supprimé.");
  }

  return (
    <form onSubmit={save} noValidate className="max-w-[1040px] pb-8">
      <header className="mb-6 flex items-center gap-3">
        <BackLink href={back} />
        <h1 className="text-title font-semibold text-fg md:text-display">{editing ? "Modifier la mission" : "Nouvelle mission"}</h1>
      </header>

      <div className="mb-4 space-y-3">
        <Alert tone="info">Une mission est un rappel quotidien. Le caissier ne la coche pas : pas de statut, pas de relance, pas de bilan.</Alert>
        {initial?.paused && <Alert tone="warn">Cette mission est en pause : plus aucun rappel.</Alert>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div className="space-y-4">
          <FormBlock title="Mission" as="section">
            <div className="space-y-1.5">
              <label htmlFor="m-title" className="block text-small font-medium text-muted">Titre</label>
              <Input id="m-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Tour de table" maxLength={80} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="m-desc" className="block text-small font-medium text-muted">Consignes <span className="font-normal text-subtle">(optionnel)</span></label>
              <Textarea id="m-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={300} placeholder="Ce que le caissier doit faire, en une ou deux phrases" />
            </div>
          </FormBlock>

          <FormBlock title="Quels jours ?">
            <div className="flex justify-between gap-1.5" role="group" aria-label="Jours de la semaine">
              {DAY_LETTERS.map((letter, d) => (
                <Chip key={d} on={days.includes(d)} aria-label={DAY_LONG[d]} onClick={() => toggleDay(d)} className="!size-11 !rounded-full !px-0">
                  {letter}
                </Chip>
              ))}
            </div>
            <button type="button" onClick={() => setDays(days.length === 7 ? [] : ALL_DAYS)} className="inline-flex min-h-11 items-center px-1 text-small font-medium text-accent-ink underline-offset-4 hover:underline">
              {days.length === 7 ? "Décocher tous les jours" : "Tous les jours"}
            </button>
          </FormBlock>

          <FormBlock title="Pour qui ?" hint="Chaque caissier reçoit la mission les jours où son planning dit qu'il est de cette équipe, et seulement pendant son service. Repos : rien.">
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Équipe">
              {TEAMS.map((tm) => (
                <Chip key={tm} on={team === tm} onClick={() => setTeam(tm)}>
                  {tm === "jour" ? <Sun size={16} strokeWidth={1.5} aria-hidden /> : tm === "soir" ? <Moon size={16} strokeWidth={1.5} aria-hidden /> : null}
                  {tm === "both" ? "Les deux" : TEAM_LABEL[tm]}
                </Chip>
              ))}
            </div>
          </FormBlock>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20">
          <FormBlock title="Quand le rappeler ?" as="section">
            <ChoiceRow label="Programmation des rappels">
              <Chip role="radio" on={mode === "times"} onClick={() => setMode("times")}><Clock size={16} strokeWidth={1.5} aria-hidden /> Horaires fixes</Chip>
              <Chip role="radio" on={mode === "interval"} onClick={() => setMode("interval")}><Repeat size={16} strokeWidth={1.5} aria-hidden /> Toutes les X min</Chip>
            </ChoiceRow>

            {mode === "times" ? (
              <div className="space-y-3">
                {times.map((t, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <TimeSelect legend={`Horaire ${i + 1}`} value={t} onChange={(v) => setTimeAt(i, v)} />
                    </div>
                    {times.length > 1 && <IconButton icon={X} label={`Retirer l'horaire ${formatTime(t)}`} onClick={() => setTimes((cur) => cur.filter((_, j) => j !== i))} />}
                  </div>
                ))}
                {times.length < MAX_MISSION_TIMES && (
                  <Button full icon={Plus} onClick={() => setTimes((cur) => [...cur, suggestTime(240)])}>Ajouter un horaire</Button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="mb-1.5 text-small font-medium text-muted">Toutes les…</p>
                  <div className="flex flex-wrap gap-2">
                    {MISSION_EVERY.map((m) => (
                      <Chip key={m} on={!custom && every === m} onClick={() => (setCustom(false), setEvery(m))}>{m} min</Chip>
                    ))}
                    <Chip on={custom} onClick={() => setCustom(true)}>Personnalisée</Chip>
                  </div>
                  {custom && (
                    <div className="mt-3 flex items-center gap-2">
                      <IntInput aria-label="Nombre de minutes entre deux rappels" value={every} max={720} onChange={setEvery} placeholder="20" className={numCls} />
                      <span className="text-body text-muted">minutes (5 à 720)</span>
                    </div>
                  )}
                </div>
                <div>
                  <p className="mb-1.5 text-small font-medium text-muted">De</p>
                  <TimeSelect legend="Heure de début" value={startTime} onChange={setStartTime} />
                </div>
                <div>
                  <p className="mb-1.5 text-small font-medium text-muted">À</p>
                  <TimeSelect legend="Heure de fin" value={endTime} onChange={setEndTime} />
                </div>
              </div>
            )}

            <p role="status" className={`flex items-start gap-2 rounded-control border px-3 py-2.5 text-small ${problem ? "border-danger/30 bg-danger/10 text-fg" : "border-hairline bg-surface-2 text-muted"}`}>
              <Bell aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              <span>{problem ?? describeMission(draft)}</span>
            </p>
            {warning && <Alert tone="warn">{warning}</Alert>}
          </FormBlock>

          {error && <Alert tone="danger">{error}</Alert>}

          <div className="space-y-2">
            <Button type="submit" variant="primary" full disabled={busy}>{busy ? "Enregistrement…" : editing ? "Enregistrer" : "Créer la mission"}</Button>
            {editing && (
              <div className="grid grid-cols-2 gap-2">
                <Button disabled={busy} onClick={duplicate} icon={Copy}>Dupliquer</Button>
                <Button disabled={busy} onClick={togglePause} icon={initial?.paused ? Play : Pause}>{initial?.paused ? "Reprendre" : "Pause"}</Button>
              </div>
            )}
            {editing && (
              <Button variant="danger" full disabled={busy} onClick={remove} icon={Trash2}>Supprimer cette mission</Button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
