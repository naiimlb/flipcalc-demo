"use client";

import Link from "next/link";
import { IntInput } from "@/components/NumInput";
import { TimeSelect } from "@/components/TimeSelect";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { describeTask } from "@/lib/describe";
import { addDays, DAY_LETTERS, DAY_LONG, TEAM_LABEL, dateKey, formatMinutes, formatServiceDate, formatTime, isAfterMidnight, isOutsideTeamRange, parseDateKey, reminderLabel, serviceDate, teamRange, validateFrequency, weekdayIndex, type TeamPref, minutesToTime, serviceConfig, shortHour, crossesMidnight, suggestTime } from "@/lib/service";
import { updateState, useAppState } from "@/lib/store";
import { listCashiers } from "@/lib/team";
import { showToast } from "@/lib/toast";
import { categoryEmoji, CATEGORIES, type Category, type Profile, type ShareMode, type Task } from "@/lib/types";

const TEAMS: TeamPref[] = ["jour", "soir", "both"];
const EVERY = [15, 30, 45, 60];
const LEADS = [0, 5, 10, 15, 30, 60];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

const field = "w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold min-h-12 focus:border-pink";
const label = "mb-2 block text-sm font-extrabold uppercase tracking-wide";
const chip = (on: boolean) =>
  `min-h-11 rounded-full border-2 px-4 text-[15px] font-bold ${on ? "border-pink bg-pink text-white" : "border-line bg-white"}`;

/**
 * Formulaire de tâche — réservé au RESPONSABLE (la base refuse toute création / modification venant d'un caissier).
 * Pour qui : équipe Jour, Soir ou les deux, ou un caissier précis ; « chacun la fait » ou « un seul s'en occupe ».
 */
export function TaskForm({ initial }: { initial?: Task }) {
  const router = useRouter();
  const app = useAppState();
  const editing = !!initial;
  const [today] = useState(() => dateKey(serviceDate(new Date())));
  const tomorrow = dateKey(addDays(parseDateKey(today), 1));

  const [title, setTitle] = useState(initial?.title ?? "");
  const [category, setCategory] = useState<Category>(initial?.category ?? "Autre");
  // Catégories du resto (sa fiche) ; une ancienne catégorie retirée depuis reste affichée pour la tâche qui l'a.
  const restoCats: string[] = app?.categories ?? [...CATEGORIES];
  const categories = initial?.category && !restoCats.includes(initial.category) ? [...restoCats, initial.category] : restoCats;
  const [note, setNote] = useState(initial?.note ?? "");
  const [team, setTeam] = useState<TeamPref>(initial?.team ?? "both");
  const [targetUser, setTargetUser] = useState<string>(initial?.targetUser ?? "");
  const [shareMode, setShareMode] = useState<ShareMode>(initial?.shareMode ?? "each");
  const [cashiers, setCashiers] = useState<Profile[]>([]);
  useEffect(() => {
    // Liste des caissiers pour « un caissier précis » (chargée une fois, sans bloquer le formulaire).
    let alive = true;
    listCashiers().then((list) => alive && setCashiers(list), () => undefined);
    return () => {
      alive = false;
    };
  }, []);
  // Programmation : une date précise, ou une répétition chaque semaine.
  const [mode, setMode] = useState<"date" | "repeat">(initial ? (initial.date ? "date" : "repeat") : "repeat");
  const [date, setDate] = useState(initial?.date ?? today);
  const [days, setDays] = useState<number[]>(initial?.days ?? ALL_DAYS);
  // Heure précise OU « Dans la journée » (sans heure) : les rappels démarrent alors au début de service du caissier, ou à l'heure choisie.
  const [noTime, setNoTime] = useState(initial?.noTime ?? false);
  const [time, setTime] = useState(initial && !initial.noTime ? initial.time : suggestTime(60));
  const [startCustom, setStartCustom] = useState(!!initial?.remindFrom);
  const [remindFrom, setRemindFrom] = useState(initial?.remindFrom ?? suggestTime(60));
  // Fréquence des rappels.
  const [remind, setRemind] = useState(initial?.remind ?? (app?.settings.defaultRemind ?? 5));
  const [repeating, setRepeating] = useState(!!initial?.repeatEvery);
  const [every, setEvery] = useState(initial?.repeatEvery ?? 30);
  const [custom, setCustom] = useState(!!initial?.repeatEvery && !EVERY.includes(initial.repeatEvery));
  const [hasEnd, setHasEnd] = useState(!!initial?.endTime);
  const [endTime, setEndTime] = useState(initial?.endTime ?? suggestTime(420));
  const [useMax, setUseMax] = useState(!!initial?.maxReminders);
  const [maxN, setMaxN] = useState(initial?.maxReminders ?? 5);
  const [untilDone, setUntilDone] = useState(initial?.untilDone ?? true);
  const [error, setError] = useState("");

  const handover = app?.settings.handover ?? serviceConfig().handover;
  const outside = !noTime && isOutsideTeamRange(time, team, handover);
  const [rangeFrom, rangeTo] = teamRange(team, handover);
  const night = !noTime && isAfterMidnight(time);
  const sortedDays = [...days].sort((a, b) => a - b);
  const leads = LEADS.includes(remind) ? LEADS : [...LEADS, remind].sort((a, b) => a - b);
  const nightDay = mode === "date" ? weekdayIndex(parseDateKey(date)) : sortedDays[0];

  // Tâche telle qu'elle serait enregistrée (sert aussi à l'aperçu des rappels).
  const draft: Task = {
    id: initial?.id ?? "nouvelle",
    title: title.trim(),
    category,
    time: noTime ? (startCustom ? remindFrom : minutesToTime(serviceConfig().open)) : time, // sans heure : simple repère de tri
    ...(noTime ? { noTime: true, ...(startCustom ? { remindFrom } : {}) } : {}),
    days: mode === "date" ? [weekdayIndex(parseDateKey(date))] : sortedDays,
    ...(mode === "date" ? { date } : {}),
    team,
    remind: noTime ? 0 : remind,
    ...(repeating ? { repeatEvery: every, ...(hasEnd ? { endTime } : {}) } : {}),
    ...(useMax ? { maxReminders: maxN } : {}),
    untilDone: repeating ? untilDone : true,
    paused: initial?.paused ?? false,
    ...(note.trim() ? { note: note.trim() } : {}),
    shareMode: targetUser ? "each" : shareMode,
    ...(targetUser ? { targetUser } : {}),
  };
  const targetPrenom = cashiers.find((c) => c.id === targetUser)?.prenom;
  const freqError = validateFrequency(draft);

  const toggleDay = (d: number) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title) return setError("Donne un nom à ta tâche.");
    if (mode === "repeat" && days.length === 0) return setError("Choisis au moins un jour.");
    if (mode === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Choisis une date.");
    if (freqError) return setError(freqError);
    if (noTime && startCustom && !remindFrom) return setError("Choisis l'heure de début des rappels.");
    const task = draft.id === "nouvelle" ? { ...draft, id: crypto.randomUUID() } : draft;
    void updateState((s) => ({
      ...s,
      tasks: editing ? s.tasks.map((t) => (t.id === task.id ? { ...task, ...(t.ownerId ? { ownerId: t.ownerId } : {}) } : t)) : [...s.tasks, task],
    }));
    showToast(editing ? "✅ Tâche modifiée" : "✅ Tâche créée", "Elle arrive aux caissiers selon leur planning.");
    router.push("/taches");
  }

  function remove() {
    if (!initial || !window.confirm(`Supprimer « ${initial.title} » ?`)) return;
    void updateState((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== initial.id) }));
    router.push("/taches");
  }

  function duplicate() {
    if (!initial) return;
    const copy: Task = { ...initial, id: crypto.randomUUID(), title: `${initial.title} (copie)`.slice(0, 60) };
    void updateState((s) => ({ ...s, tasks: [...s.tasks, copy] }));
    showToast("📄 Tâche dupliquée", "Tu peux maintenant modifier la copie.");
    router.push(`/tache/${copy.id}`);
  }

  function togglePause() {
    if (!initial) return;
    void updateState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === initial.id ? { ...t, paused: !t.paused } : t)) }));
    router.push("/taches");
  }

  return (
    <form onSubmit={save} noValidate className="space-y-6 pb-8">
      <header className="flex items-center gap-3">
        <Link href="/taches" aria-label="Retour" className="flex size-12 items-center justify-center rounded-full bg-white shadow-card">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <h1 className="h-street text-3xl">{editing ? "Modifier" : "Nouvelle tâche"}</h1>
      </header>

      {initial?.paused && (
        <p className="rounded-2xl bg-pink-soft p-3 text-sm font-bold text-pink-deep">⏸️ Cette tâche est en pause : elle n&apos;apparaît plus et ne sonne plus.</p>
      )}

      <div>
        <label htmlFor="title" className={label}>Titre</label>
        <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Compter le fond de caisse" maxLength={60} className={field} />
      </div>

      <fieldset>
        <legend className={label}>Catégorie <span className="font-medium normal-case text-mute">(optionnel)</span></legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={category === "Autre"} onClick={() => setCategory("Autre")} className={chip(category === "Autre")}>Aucune</button>
          {categories.filter((c) => c !== "Autre").map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c)}>
              {categoryEmoji(c)} {c}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>Pour qui ?</legend>
        <div className="grid grid-cols-3 gap-2">
          {TEAMS.map((tm) => (
            <button
              key={tm}
              type="button"
              aria-pressed={team === tm}
              onClick={() => setTeam(tm)}
              className={`min-h-12 rounded-2xl border-2 px-1 text-sm font-bold leading-tight ${team === tm ? "border-pink bg-pink text-white" : "border-line bg-white"}`}
            >
              {tm === "jour" ? "☀️ " : tm === "soir" ? "🌙 " : ""}
              {tm === "both" ? "Les deux" : TEAM_LABEL[tm]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs font-medium text-mute">Chaque caissier reçoit la tâche les jours où son planning dit qu&apos;il est de cette équipe. Repos ou planning vide : il ne reçoit rien.</p>
        <label htmlFor="target" className="mb-1 mt-4 block text-sm font-bold text-mute">Ou un caissier précis (facultatif)</label>
        <select id="target" value={targetUser} onChange={(e) => setTargetUser(e.target.value)} className={field}>
          <option value="">Toute l&apos;équipe choisie</option>
          {cashiers.map((c) => (
            <option key={c.id} value={c.id}>{c.prenom}</option>
          ))}
        </select>
        {!targetUser && (
          <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Qui la fait">
            <button type="button" role="radio" aria-checked={shareMode === "each"} onClick={() => setShareMode("each")} className={`min-h-12 rounded-2xl border-2 px-2 text-sm font-bold leading-tight ${shareMode === "each" ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
              👥 Chacun la fait
            </button>
            <button type="button" role="radio" aria-checked={shareMode === "one"} onClick={() => setShareMode("one")} className={`min-h-12 rounded-2xl border-2 px-2 text-sm font-bold leading-tight ${shareMode === "one" ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
              🙋 Un seul s&apos;en occupe
            </button>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className={label}>Quand ?</legend>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={mode === "date"} onClick={() => setMode("date")} className={`min-h-12 rounded-2xl border-2 text-[15px] font-bold ${mode === "date" ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            📅 Une seule date
          </button>
          <button type="button" aria-pressed={mode === "repeat"} onClick={() => setMode("repeat")} className={`min-h-12 rounded-2xl border-2 text-[15px] font-bold ${mode === "repeat" ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            🔁 Répéter
          </button>
        </div>

        {mode === "date" ? (
          <div>
            <div className="mb-2 flex gap-2">
              <button type="button" aria-pressed={date === today} onClick={() => setDate(today)} className={chip(date === today)}>Aujourd&apos;hui</button>
              <button type="button" aria-pressed={date === tomorrow} onClick={() => setDate(tomorrow)} className={chip(date === tomorrow)}>Demain</button>
            </div>
            <input type="date" aria-label="Date de la journée de service" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
            {/^\d{4}-\d{2}-\d{2}$/.test(date) && <p className="mt-2 text-xs font-medium text-mute">Journée de service du {formatServiceDate(parseDateKey(date))}.</p>}
          </div>
        ) : (
          <div>
            <div className="flex justify-between gap-1.5" role="group" aria-label="Jours de répétition">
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
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className={label}>Heure</legend>
        <div className="mb-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Heure précise ou dans la journée">
          <button type="button" role="radio" aria-checked={!noTime} onClick={() => setNoTime(false)} className={`min-h-12 rounded-2xl border-2 text-[15px] font-bold ${!noTime ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            ⏰ Heure précise
          </button>
          <button type="button" role="radio" aria-checked={noTime} onClick={() => setNoTime(true)} className={`min-h-12 rounded-2xl border-2 text-[15px] font-bold ${noTime ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            🕐 Dans la journée
          </button>
        </div>
        {noTime ? (
          <div className="space-y-3">
            <p className="text-xs font-medium text-mute">Sans heure précise : la tâche apparaît dans « Dans la journée », sous les tâches qui ont une heure.</p>
            <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Début des rappels">
              <button type="button" role="radio" aria-checked={!startCustom} onClick={() => setStartCustom(false)} className={`min-h-12 rounded-2xl border-2 px-4 text-left text-[15px] font-bold ${!startCustom ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
                Rappels dès le début du service ({shortHour(serviceConfig().open)} ou la relève)
              </button>
              <button type="button" role="radio" aria-checked={startCustom} onClick={() => setStartCustom(true)} className={`min-h-12 rounded-2xl border-2 px-4 text-left text-[15px] font-bold ${startCustom ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
                Rappels à partir d&apos;une heure
              </button>
            </div>
            {startCustom && <TimeSelect legend="Début des rappels" value={remindFrom} onChange={setRemindFrom} />}
          </div>
        ) : (
          <>
            <TimeSelect legend="Heure de début" value={time} onChange={setTime} />
            <p className="mt-2 text-xs font-medium text-mute">Journée de service de {shortHour(serviceConfig().open)} à {shortHour(serviceConfig().end)}{crossesMidnight() ? " : après minuit, la tâche reste dans la journée de la veille" : ""}.</p>
            {night && nightDay !== undefined && (
              <p className="mt-3 rounded-2xl bg-pink-soft p-3 text-[13px] font-semibold leading-snug text-pink-deep">
                🌙 {formatTime(time)} est après minuit : pour la journée du {DAY_LONG[nightDay]}, le rappel sonnera dans la nuit du {DAY_LONG[nightDay]} au {DAY_LONG[(nightDay + 1) % 7]}.
              </p>
            )}
            {outside && (
              <p role="status" className="mt-3 rounded-2xl bg-pink-soft p-3 text-[13px] font-semibold leading-snug text-pink-deep">
                ⚠️ {formatTime(time)} est en dehors de la plage de « {TEAM_LABEL[team].toLowerCase()} » ({formatMinutes(rangeFrom)} → {formatMinutes(rangeTo)}). Tu peux enregistrer quand même.
              </p>
            )}
          </>
        )}
      </fieldset>

      <section className="space-y-4 rounded-3xl bg-white p-4 shadow-card" aria-label="Notifications">
        <h2 className="h-street text-xl">🔔 Fréquence des rappels</h2>

        <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Fréquence">
          <button type="button" role="radio" aria-checked={!repeating} onClick={() => setRepeating(false)} className={`min-h-12 rounded-2xl border-2 px-4 text-left text-[15px] font-bold ${!repeating ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            {noTime ? "Une seule fois" : "Une seule fois à l'heure prévue"}
          </button>
          <button type="button" role="radio" aria-checked={repeating} onClick={() => setRepeating(true)} className={`min-h-12 rounded-2xl border-2 px-4 text-left text-[15px] font-bold ${repeating ? "border-pink bg-pink text-white" : "border-line bg-white"}`}>
            Répéter le rappel
          </button>
        </div>

        {repeating && (
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-bold text-mute">Toutes les…</p>
              <div className="flex flex-wrap gap-2">
                {EVERY.map((m) => (
                  <button key={m} type="button" aria-pressed={!custom && every === m} onClick={() => (setCustom(false), setEvery(m))} className={chip(!custom && every === m)}>
                    {m} min
                  </button>
                ))}
                <button type="button" aria-pressed={custom} onClick={() => setCustom(true)} className={chip(custom)}>Personnalisée</button>
              </div>
              {custom && (
                <div className="mt-3 flex items-center gap-2">
                  <IntInput
                    aria-label="Nombre de minutes entre deux rappels"
                    value={every}
                    max={720}
                    onChange={setEvery}
                    placeholder="20"
                    className="h-12 w-24 rounded-2xl border-2 border-line bg-white text-center text-[17px] font-extrabold focus:border-pink"
                  />
                  <span className="font-semibold">minutes (5 à 720)</span>
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 text-sm font-bold text-mute">Heure de fin des rappels</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={!hasEnd} onClick={() => setHasEnd(false)} className={chip(!hasEnd)}>Fin du service</button>
                <button type="button" aria-pressed={hasEnd} onClick={() => setHasEnd(true)} className={chip(hasEnd)}>Une heure précise</button>
              </div>
              {hasEnd && (
                <div className="mt-3">
                  <TimeSelect legend="Heure de fin" value={endTime} onChange={setEndTime} />
                </div>
              )}
            </div>

            <div>
              <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-pink-soft px-4 py-2 text-[15px] font-bold">
                <input type="checkbox" checked={useMax} onChange={(e) => setUseMax(e.target.checked)} className="size-6 accent-pink" />
                Limiter le nombre de rappels
              </label>
              {useMax && (
                <div className="mt-3 flex items-center gap-2">
                  <IntInput aria-label="Nombre maximum de rappels" value={maxN} max={100} onChange={setMaxN} placeholder="5" className="h-12 w-24 rounded-2xl border-2 border-line bg-white text-center text-[17px] font-extrabold focus:border-pink" />
                  <span className="font-semibold">rappels au maximum</span>
                </div>
              )}
            </div>

            <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-pink-soft px-4 py-2 text-[15px] font-bold">
              <input type="checkbox" checked={untilDone} onChange={(e) => setUntilDone(e.target.checked)} className="size-6 accent-pink" />
              Répéter jusqu&apos;à ce que ce soit fait
            </label>
          </div>
        )}

        {!noTime && (
        <div>
          <p className="mb-2 text-sm font-bold text-mute">Premier rappel</p>
          <div className="flex flex-wrap gap-2">
            {leads.map((m) => (
              <button key={m} type="button" aria-pressed={remind === m} onClick={() => setRemind(m)} className={chip(remind === m)}>
                {reminderLabel(m)}
              </button>
            ))}
          </div>
        </div>
        )}

        <p role="status" className={`rounded-2xl p-3 text-[14px] font-semibold leading-snug ${freqError ? "bg-ink text-white" : "bg-pink-soft text-pink-deep"}`}>
          {freqError ?? describeTask(draft, targetPrenom, today)}
        </p>
      </section>

      <div>
        <label htmlFor="note" className={label}>Note <span className="font-medium normal-case text-mute">(optionnel)</span></label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={200} placeholder="Une précision (facultatif)" className={`${field} py-3`} />
      </div>

      {error && <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}

      <div className="space-y-3">
        <button type="submit" className="min-h-14 w-full rounded-full bg-pink text-lg font-extrabold text-white shadow-pop">
          {editing ? "Enregistrer" : "Créer la tâche"}
        </button>
        {editing && (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={duplicate} className="min-h-12 rounded-full border-2 border-ink/15 bg-white text-base font-bold">📄 Dupliquer</button>
            <button type="button" onClick={togglePause} className="min-h-12 rounded-full border-2 border-ink/15 bg-white text-base font-bold">
              {initial?.paused ? "▶️ Reprendre" : "⏸️ Pause"}
            </button>
          </div>
        )}
        {editing && (
          <button type="button" onClick={remove} className="min-h-12 w-full rounded-full border-2 border-ink/15 bg-white text-base font-bold text-pink-deep">
            Supprimer cette tâche
          </button>
        )}
      </div>
    </form>
  );
}
