"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IntInput } from "@/components/NumInput";
import { TimeSelect } from "@/components/TimeSelect";
import { deleteMission, duplicateMission, insertMission, MissionError, setMissionPaused, updateMission } from "@/lib/mission-data";
import { describeMission, MAX_MISSION_TIMES, MISSION_EVERY, missionReachWarning, validateMission, type Mission, type MissionMode } from "@/lib/missions";
import { DAY_LETTERS, DAY_LONG, TEAM_LABEL, formatTime, type TeamPref, serviceConfig, suggestTime } from "@/lib/service";
import { useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";

const TEAMS: TeamPref[] = ["jour", "soir", "both"];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const field = "w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold min-h-12 focus:border-pink";
const label = "mb-2 block text-sm font-extrabold uppercase tracking-wide";
const chip = (on: boolean) => `min-h-11 rounded-full border-2 px-4 text-[15px] font-bold ${on ? "border-pink bg-pink text-white" : "border-line bg-white"}`;
const choice = (on: boolean) => `min-h-12 rounded-2xl border-2 px-2 text-[15px] font-bold leading-tight ${on ? "border-pink bg-pink text-white" : "border-line bg-white"}`;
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
    void run(() => (editing ? updateMission(draft) : insertMission(uid, draft)), editing ? "✅ Mission modifiée" : "✅ Mission créée", "Les rappels suivent le planning des caissiers.");
  }
  function remove() {
    if (!initial || !window.confirm(`Supprimer « ${initial.title} » ?`)) return;
    void run(() => deleteMission(initial.id), "🗑️ Mission supprimée", "Plus aucun rappel.");
  }
  function duplicate() {
    if (!initial) return;
    void run(() => duplicateMission(uid, initial), "📄 Mission dupliquée", "Tu peux maintenant modifier la copie.");
  }
  function togglePause() {
    if (!initial) return;
    void run(() => setMissionPaused(initial.id, !initial.paused), initial.paused ? "▶️ Mission reprise" : "⏸️ Mission en pause", initial.paused ? "Les rappels reprennent." : "Plus aucun rappel, rien n'est supprimé.");
  }

  return (
    <form onSubmit={save} noValidate className="space-y-6 pb-8">
      <header className="flex items-center gap-3">
        <Link href={back} aria-label="Retour" className="flex size-12 items-center justify-center rounded-full bg-white shadow-card">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <h1 className="h-street text-3xl">{editing ? "Modifier" : "Nouvelle mission"}</h1>
      </header>

      <p className="rounded-2xl bg-pink-soft p-3 text-[13px] font-semibold leading-snug text-pink-deep">
        🔔 Une mission est un rappel quotidien. Le caissier ne la coche pas : pas de statut, pas de relance, pas de bilan.
      </p>
      {initial?.paused && <p className="rounded-2xl bg-ink p-3 text-sm font-bold text-white">⏸️ Cette mission est en pause : plus aucun rappel.</p>}

      <div>
        <label htmlFor="m-title" className={label}>Titre</label>
        <input id="m-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Tour de table" maxLength={80} className={field} />
      </div>

      <div>
        <label htmlFor="m-desc" className={label}>Consignes <span className="font-medium normal-case text-mute">(optionnel)</span></label>
        <textarea id="m-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={300} placeholder="Ce que le caissier doit faire, en une ou deux phrases" className={`${field} py-3`} />
      </div>

      <fieldset>
        <legend className={label}>Quels jours ?</legend>
        <div className="flex justify-between gap-1.5" role="group" aria-label="Jours de la semaine">
          {DAY_LETTERS.map((letter, d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(d)}
              aria-label={DAY_LONG[d]}
              onClick={() => toggleDay(d)}
              className={`size-11 rounded-full border-2 text-base font-extrabold ${days.includes(d) ? "border-pink bg-pink text-white" : "border-line bg-white text-mute"}`}
            >
              {letter}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setDays(days.length === 7 ? [] : ALL_DAYS)} className="mt-2 min-h-11 rounded-full px-3 text-sm font-bold text-pink-deep underline">
          {days.length === 7 ? "Décocher tous les jours" : "Tous les jours"}
        </button>
      </fieldset>

      <fieldset>
        <legend className={label}>Pour qui ?</legend>
        <div className="grid grid-cols-3 gap-2">
          {TEAMS.map((tm) => (
            <button key={tm} type="button" aria-pressed={team === tm} onClick={() => setTeam(tm)} className={choice(team === tm)}>
              {tm === "jour" ? "☀️ " : tm === "soir" ? "🌙 " : ""}
              {tm === "both" ? "Les deux" : TEAM_LABEL[tm]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs font-medium text-mute">Chaque caissier reçoit la mission les jours où son planning dit qu&apos;il est de cette équipe, et seulement pendant son service. Repos : rien.</p>
      </fieldset>

      <section className="space-y-4 rounded-3xl bg-white p-4 shadow-card" aria-label="Rappels">
        <h2 className="h-street text-xl">🔔 Quand le rappeler ?</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Programmation des rappels">
          <button type="button" role="radio" aria-checked={mode === "times"} onClick={() => setMode("times")} className={choice(mode === "times")}>🕛 Horaires fixes</button>
          <button type="button" role="radio" aria-checked={mode === "interval"} onClick={() => setMode("interval")} className={choice(mode === "interval")}>🔁 Toutes les X min</button>
        </div>

        {mode === "times" ? (
          <div className="space-y-3">
            {times.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <TimeSelect legend={`Horaire ${i + 1}`} value={t} onChange={(v) => setTimeAt(i, v)} />
                </div>
                {times.length > 1 && (
                  <button type="button" onClick={() => setTimes((cur) => cur.filter((_, j) => j !== i))} aria-label={`Retirer l'horaire ${formatTime(t)}`} className="size-12 shrink-0 rounded-full border-2 border-line bg-white text-xl font-extrabold text-pink-deep">×</button>
                )}
              </div>
            ))}
            {times.length < MAX_MISSION_TIMES && (
              <button type="button" onClick={() => setTimes((cur) => [...cur, suggestTime(240)])} className="min-h-12 w-full rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">+ Ajouter un horaire</button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-bold text-mute">Toutes les…</p>
              <div className="flex flex-wrap gap-2">
                {MISSION_EVERY.map((m) => (
                  <button key={m} type="button" aria-pressed={!custom && every === m} onClick={() => (setCustom(false), setEvery(m))} className={chip(!custom && every === m)}>{m} min</button>
                ))}
                <button type="button" aria-pressed={custom} onClick={() => setCustom(true)} className={chip(custom)}>Personnalisée</button>
              </div>
              {custom && (
                <div className="mt-3 flex items-center gap-2">
                  <IntInput aria-label="Nombre de minutes entre deux rappels" value={every} max={720} onChange={setEvery} placeholder="20" className="h-12 w-24 rounded-2xl border-2 border-line bg-white text-center text-[17px] font-extrabold focus:border-pink" />
                  <span className="font-semibold">minutes (5 à 720)</span>
                </div>
              )}
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-mute">De</p>
              <TimeSelect legend="Heure de début" value={startTime} onChange={setStartTime} />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-mute">À</p>
              <TimeSelect legend="Heure de fin" value={endTime} onChange={setEndTime} />
            </div>
          </div>
        )}

        <p role="status" className={`rounded-2xl p-3 text-[14px] font-semibold leading-snug ${problem ? "bg-ink text-white" : "bg-pink-soft text-pink-deep"}`}>
          {problem ?? describeMission(draft)}
        </p>
        {warning && <p role="status" className="rounded-2xl bg-pink-soft p-3 text-[13px] font-semibold leading-snug text-pink-deep">⚠️ {warning}</p>}
      </section>

      {error && <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}

      <div className="space-y-3">
        <button type="submit" disabled={busy} className="min-h-14 w-full rounded-full bg-pink text-lg font-extrabold text-white shadow-pop disabled:opacity-50">
          {busy ? "Enregistrement…" : editing ? "Enregistrer" : "Créer la mission"}
        </button>
        {editing && (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={busy} onClick={duplicate} className="min-h-12 rounded-full border-2 border-ink/15 bg-white text-base font-bold disabled:opacity-50">📄 Dupliquer</button>
            <button type="button" disabled={busy} onClick={togglePause} className="min-h-12 rounded-full border-2 border-ink/15 bg-white text-base font-bold disabled:opacity-50">{initial?.paused ? "▶️ Reprendre" : "⏸️ Pause"}</button>
          </div>
        )}
        {editing && (
          <button type="button" disabled={busy} onClick={remove} className="min-h-12 w-full rounded-full border-2 border-ink/15 bg-white text-base font-bold text-pink-deep disabled:opacity-50">
            Supprimer cette mission
          </button>
        )}
      </div>
    </form>
  );
}
