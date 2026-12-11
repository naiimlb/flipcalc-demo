"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarClock, Copy, Moon, Pause, Play, Repeat, Sun, Trash2, Users, User } from "lucide-react";
import { IntInput } from "@/components/NumInput";
import { TimeSelect } from "@/components/TimeSelect";
import { Alert, BackLink, Button, CheckRow, Chip, ChoiceRow, FormBlock, Input, inputClass, Select, Textarea } from "@/components/ui";
import { describeTask } from "@/lib/describe";
import { addDays, DAY_LETTERS, DAY_LONG, TEAM_LABEL, dateKey, formatMinutes, formatServiceDate, formatTime, isAfterMidnight, isOutsideTeamRange, parseDateKey, reminderLabel, serviceDate, teamRange, validateFrequency, weekdayIndex, type TeamPref, minutesToTime, serviceConfig, shortHour, crossesMidnight, suggestTime } from "@/lib/service";
import { updateState, useAppState } from "@/lib/store";
import { listCashiers } from "@/lib/team";
import { showToast } from "@/lib/toast";
import { CATEGORIES, type Category, type Profile, type ShareMode, type Task } from "@/lib/types";

const TEAMS: TeamPref[] = ["jour", "soir", "both"];
const EVERY = [15, 30, 45, 60];
const LEADS = [0, 5, 10, 15, 30, 60];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const numCls = `${inputClass} !w-24 text-center tnum`;

/**
 * Formulaire de tâche — réservé au RESPONSABLE (la base refuse toute création / modification venant d'un caissier).
 * Pour qui : équipe Jour, Soir ou les deux, ou un caissier précis ; « chacun la fait » ou « un seul s'en occupe ».
 * Sur grand écran : deux colonnes (qui / quand à gauche, rappels / note / actions à droite).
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
    showToast(editing ? "Tâche modifiée" : "Tâche créée", "Elle arrive aux caissiers selon leur planning.");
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
    showToast("Tâche dupliquée", "Tu peux maintenant modifier la copie.");
    router.push(`/tache/${copy.id}`);
  }

  function togglePause() {
    if (!initial) return;
    void updateState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === initial.id ? { ...t, paused: !t.paused } : t)) }));
    router.push("/taches");
  }

  return (
    <form onSubmit={save} noValidate className="max-w-[1040px] pb-8">
      <header className="mb-6 flex items-center gap-3">
        <BackLink href="/taches" />
        <h1 className="text-title font-semibold text-fg md:text-display">{editing ? "Modifier la tâche" : "Nouvelle tâche"}</h1>
      </header>

      {initial?.paused && (
        <div className="mb-4">
          <Alert tone="warn">Cette tâche est en pause : elle n&apos;apparaît plus et ne sonne plus.</Alert>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div className="space-y-4">
          <FormBlock title="Tâche" as="section">
            <div className="space-y-1.5">
              <label htmlFor="title" className="block text-small font-medium text-muted">Titre</label>
              <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Compter le fond de caisse" maxLength={60} />
            </div>
            <div>
              <p className="mb-1.5 text-small font-medium text-muted">Catégorie <span className="font-normal text-subtle">(optionnel)</span></p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Catégorie">
                <Chip on={category === "Autre"} onClick={() => setCategory("Autre")}>Aucune</Chip>
                {categories.filter((c) => c !== "Autre").map((c) => (
                  <Chip key={c} on={category === c} onClick={() => setCategory(c)}>{c}</Chip>
                ))}
              </div>
            </div>
          </FormBlock>

          <FormBlock title="Pour qui ?" hint="Chaque caissier reçoit la tâche les jours où son planning dit qu'il est de cette équipe. Repos ou planning vide : il ne reçoit rien.">
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Équipe">
              {TEAMS.map((tm) => (
                <Chip key={tm} on={team === tm} onClick={() => setTeam(tm)}>
                  {tm === "jour" ? <Sun size={16} strokeWidth={1.5} aria-hidden /> : tm === "soir" ? <Moon size={16} strokeWidth={1.5} aria-hidden /> : null}
                  {tm === "both" ? "Les deux" : TEAM_LABEL[tm]}
                </Chip>
              ))}
            </div>
            <div className="space-y-1.5">
              <label htmlFor="target" className="block text-small font-medium text-muted">Ou un caissier précis (facultatif)</label>
              <Select id="target" value={targetUser} onChange={(e) => setTargetUser(e.target.value)}>
                <option value="">Toute l&apos;équipe choisie</option>
                {cashiers.map((c) => (
                  <option key={c.id} value={c.id}>{c.prenom}</option>
                ))}
              </Select>
            </div>
            {!targetUser && (
              <ChoiceRow label="Qui la fait">
                <Chip role="radio" on={shareMode === "each"} onClick={() => setShareMode("each")}><Users size={16} strokeWidth={1.5} aria-hidden /> Chacun la fait</Chip>
                <Chip role="radio" on={shareMode === "one"} onClick={() => setShareMode("one")}><User size={16} strokeWidth={1.5} aria-hidden /> Un seul s&apos;en occupe</Chip>
              </ChoiceRow>
            )}
          </FormBlock>

          <FormBlock title="Quand ?">
            <ChoiceRow label="Une date ou une répétition">
              <Chip role="radio" on={mode === "date"} onClick={() => setMode("date")}><CalendarClock size={16} strokeWidth={1.5} aria-hidden /> Une seule date</Chip>
              <Chip role="radio" on={mode === "repeat"} onClick={() => setMode("repeat")}><Repeat size={16} strokeWidth={1.5} aria-hidden /> Répéter</Chip>
            </ChoiceRow>
            {mode === "date" ? (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Chip on={date === today} onClick={() => setDate(today)}>Aujourd&apos;hui</Chip>
                  <Chip on={date === tomorrow} onClick={() => setDate(tomorrow)}>Demain</Chip>
                </div>
                <Input type="date" aria-label="Date de la journée de service" value={date} onChange={(e) => setDate(e.target.value)} />
                {/^\d{4}-\d{2}-\d{2}$/.test(date) && <p className="text-small text-subtle">Journée de service du {formatServiceDate(parseDateKey(date))}.</p>}
              </div>
            ) : (
              <div>
                <div className="flex justify-between gap-1.5" role="group" aria-label="Jours de répétition">
                  {DAY_LETTERS.map((letter, d) => (
                    <Chip key={d} on={days.includes(d)} aria-label={DAY_LONG[d]} onClick={() => toggleDay(d)} className="!size-11 !rounded-full !px-0">
                      {letter}
                    </Chip>
                  ))}
                </div>
                <button type="button" onClick={() => setDays(days.length === 7 ? [] : ALL_DAYS)} className="mt-1 inline-flex min-h-11 items-center px-1 text-small font-medium text-accent-ink underline-offset-4 hover:underline">
                  {days.length === 7 ? "Décocher tous les jours" : "Tous les jours"}
                </button>
              </div>
            )}
          </FormBlock>

          <FormBlock title="Heure">
            <ChoiceRow label="Heure précise ou dans la journée">
              <Chip role="radio" on={!noTime} onClick={() => setNoTime(false)}>Heure précise</Chip>
              <Chip role="radio" on={noTime} onClick={() => setNoTime(true)}>Dans la journée</Chip>
            </ChoiceRow>
            {noTime ? (
              <div className="space-y-3">
                <p className="text-small text-subtle">Sans heure précise : la tâche apparaît dans « Dans la journée », sous les tâches qui ont une heure.</p>
                <ChoiceRow cols={1} label="Début des rappels">
                  <Chip role="radio" on={!startCustom} onClick={() => setStartCustom(false)} className="!justify-start text-left">Rappels dès le début du service ({shortHour(serviceConfig().open)} ou la relève)</Chip>
                  <Chip role="radio" on={startCustom} onClick={() => setStartCustom(true)} className="!justify-start text-left">Rappels à partir d&apos;une heure</Chip>
                </ChoiceRow>
                {startCustom && <TimeSelect legend="Début des rappels" value={remindFrom} onChange={setRemindFrom} />}
              </div>
            ) : (
              <>
                <TimeSelect legend="Heure de début" value={time} onChange={setTime} />
                <p className="text-small text-subtle">Journée de service de {shortHour(serviceConfig().open)} à {shortHour(serviceConfig().end)}{crossesMidnight() ? " : après minuit, la tâche reste dans la journée de la veille" : ""}.</p>
                {night && nightDay !== undefined && (
                  <Alert tone="info">
                    {formatTime(time)} est après minuit : pour la journée du {DAY_LONG[nightDay]}, le rappel sonnera dans la nuit du {DAY_LONG[nightDay]} au {DAY_LONG[(nightDay + 1) % 7]}.
                  </Alert>
                )}
                {outside && (
                  <Alert tone="warn">
                    {formatTime(time)} est en dehors de la plage de « {TEAM_LABEL[team].toLowerCase()} » ({formatMinutes(rangeFrom)} → {formatMinutes(rangeTo)}). Tu peux enregistrer quand même.
                  </Alert>
                )}
              </>
            )}
          </FormBlock>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20">
          <FormBlock title="Fréquence des rappels" as="section">
            <ChoiceRow cols={1} label="Fréquence">
              <Chip role="radio" on={!repeating} onClick={() => setRepeating(false)} className="!justify-start">{noTime ? "Une seule fois" : "Une seule fois à l'heure prévue"}</Chip>
              <Chip role="radio" on={repeating} onClick={() => setRepeating(true)} className="!justify-start">Répéter le rappel</Chip>
            </ChoiceRow>

            {repeating && (
              <div className="space-y-4">
                <div>
                  <p className="mb-1.5 text-small font-medium text-muted">Toutes les…</p>
                  <div className="flex flex-wrap gap-2">
                    {EVERY.map((m) => (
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
                  <p className="mb-1.5 text-small font-medium text-muted">Heure de fin des rappels</p>
                  <div className="flex flex-wrap gap-2">
                    <Chip on={!hasEnd} onClick={() => setHasEnd(false)}>Fin du service</Chip>
                    <Chip on={hasEnd} onClick={() => setHasEnd(true)}>Une heure précise</Chip>
                  </div>
                  {hasEnd && (
                    <div className="mt-3">
                      <TimeSelect legend="Heure de fin" value={endTime} onChange={setEndTime} />
                    </div>
                  )}
                </div>

                <div>
                  <CheckRow checked={useMax} onChange={setUseMax}>Limiter le nombre de rappels</CheckRow>
                  {useMax && (
                    <div className="mt-3 flex items-center gap-2">
                      <IntInput aria-label="Nombre maximum de rappels" value={maxN} max={100} onChange={setMaxN} placeholder="5" className={numCls} />
                      <span className="text-body text-muted">rappels au maximum</span>
                    </div>
                  )}
                </div>

                <CheckRow checked={untilDone} onChange={setUntilDone}>Répéter jusqu&apos;à ce que ce soit fait</CheckRow>
              </div>
            )}

            {!noTime && (
              <div>
                <p className="mb-1.5 text-small font-medium text-muted">Premier rappel</p>
                <div className="flex flex-wrap gap-2">
                  {leads.map((m) => (
                    <Chip key={m} on={remind === m} onClick={() => setRemind(m)}>{reminderLabel(m)}</Chip>
                  ))}
                </div>
              </div>
            )}

            <p role="status" className={`rounded-control border px-3 py-2.5 text-small ${freqError ? "border-danger/30 bg-danger/10 text-fg" : "border-hairline bg-surface-2 text-muted"}`}>
              {freqError ?? describeTask(draft, targetPrenom, today)}
            </p>
          </FormBlock>

          <FormBlock title="Note" as="section">
            <Textarea id="note" aria-label="Note (optionnel)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={200} placeholder="Une précision (facultatif)" />
          </FormBlock>

          {error && <Alert tone="danger">{error}</Alert>}

          <div className="space-y-2">
            <Button type="submit" variant="primary" full>{editing ? "Enregistrer" : "Créer la tâche"}</Button>
            {editing && (
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={duplicate} icon={Copy}>Dupliquer</Button>
                <Button onClick={togglePause} icon={initial?.paused ? Play : Pause}>{initial?.paused ? "Reprendre" : "Pause"}</Button>
              </div>
            )}
            {editing && (
              <Button variant="danger" full onClick={remove} icon={Trash2}>Supprimer cette tâche</Button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
