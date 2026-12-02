"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useFlip } from "@/lib/flip";
import { cssMs } from "@/lib/splash";
import { Header } from "@/components/Header";
import { MissionsList } from "@/components/MissionsList";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { describeTask } from "@/lib/describe";
import { DAY_SHORT, frequencyLabel, planSortKey, TEAM_LABEL, timeLabel } from "@/lib/service";
import { updateState, useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";
import { CATEGORY_EMOJI, type Task } from "@/lib/types";

function whenLabel(t: Task): string {
  if (t.date) return `le ${t.date.split("-").reverse().join("/")}`;
  if (t.days.length === 7) return "tous les jours";
  return t.days.map((d) => DAY_SHORT[d]).join(" ");
}

const small = "min-h-11 rounded-full border-2 border-line bg-white px-3 text-sm font-bold";

/** Toutes les tâches (responsable) : créer, modifier, dupliquer, mettre en pause, supprimer. Les caissiers ne les gèrent jamais. */
function TasksList() {
  const state = useAppState();
  const router = useRouter();
  const [showArchived, setShowArchived] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null); // carte en train de disparaître
  const flipRef = useFlip<HTMLUListElement>();
  if (!state) return <Skeleton />;

  const sorted = [...state.tasks].sort((a, b) => Number(a.paused) - Number(b.paused) || planSortKey(a) - planSortKey(b) || a.title.localeCompare(b.title, "fr"));
  const cashierName = (t: Task) => (t.targetUser ? "un caissier précis" : null);

  const togglePause = (id: string) => void updateState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, paused: !t.paused } : t)) }));

  const duplicate = (t: Task) => {
    const copy: Task = { ...t, id: crypto.randomUUID(), title: `${t.title} (copie)`.slice(0, 60), archived: undefined, ownerId: undefined };
    void updateState((s) => ({ ...s, tasks: [...s.tasks, copy] }));
    showToast("📄 Tâche dupliquée", "Tu peux maintenant modifier la copie.");
    router.push(`/tache/${copy.id}`);
  };

  const remove = (t: Task) => {
    if (!window.confirm(`Supprimer « ${t.title} » ? Les caissiers ne la recevront plus.`)) return;
    // La carte s'efface en douceur, puis les autres glissent pour combler la place (useFlip) : aucun saut.
    setLeaving(t.id);
    setTimeout(() => {
      void updateState((s) => ({ ...s, tasks: s.tasks.filter((x) => x.id !== t.id) }));
      setLeaving(null);
    }, cssMs("--dur-fast", 150));
  };

  return (
    <>
      <p className="mb-4 text-sm font-medium text-mute">
        Ce qu&apos;il y a à faire, à cocher. Toi seul(e) les crées et les modifies : elles arrivent aux caissiers selon leur planning.
      </p>
      <Link href="/tache/nouvelle" className="mb-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-pink text-lg font-extrabold text-white shadow-pop">
        <span aria-hidden className="text-3xl font-light leading-none">+</span> Créer une tâche
      </Link>

      {sorted.length === 0 ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-card" role="status">
          <p className="text-lg font-extrabold leading-snug">Aucune tâche pour l&apos;instant.</p>
          <p className="mt-1 text-[15px] font-medium text-mute">Crée la première : les caissiers la reçoivent selon leur planning.</p>
        </div>
      ) : (
        <ul ref={flipRef} className="space-y-3">
          {sorted.map((t, i) => (
            <li
              key={t.id}
              data-flip={t.id}
              style={i < 8 ? ({ "--i": i } as React.CSSProperties) : undefined}
              className={`rounded-3xl bg-white p-4 shadow-card transition-opacity duration-[var(--dur-base)] ${i < 8 ? "anim-item" : ""} ${leaving === t.id ? "anim-leave" : ""} ${t.paused ? "opacity-70" : ""}`}
            >
              <Link href={`/tache/${t.id}`} className="block">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-extrabold tabular-nums text-pink-deep">{timeLabel(t)}</span>
                  {t.paused && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-white">⏸️ En pause</span>}
                  {cashierName(t) && <span className="rounded-full bg-pink-soft px-2 py-0.5 text-[11px] font-bold text-pink-deep">🎯 {cashierName(t)}</span>}
                  {t.shareMode === "one" && !t.targetUser && <span className="rounded-full bg-pink-soft px-2 py-0.5 text-[11px] font-bold text-pink-deep">🙋 un seul</span>}
                </p>
                <p className="text-[17px] font-bold leading-snug">{t.title}</p>
                <p className="mt-0.5 text-[13px] font-medium text-mute">
                  {CATEGORY_EMOJI[t.category]} {whenLabel(t)} · {TEAM_LABEL[t.team]} · 🔔 {frequencyLabel(t)}
                </p>
              </Link>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/tache/${t.id}`} className={`${small} inline-flex items-center`}>✏️ Modifier</Link>
                <button type="button" onClick={() => duplicate(t)} className={small}>📄 Dupliquer</button>
                <button type="button" onClick={() => togglePause(t.id)} className={small}>{t.paused ? "▶️ Reprendre" : "⏸️ Pause"}</button>
                <button type="button" onClick={() => remove(t)} className={`${small} text-pink-deep`}>🗑️ Supprimer</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {state.archivedTasks.length > 0 && (
        <section className="mt-8" aria-label="Tâches archivées">
          <button type="button" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)} className="flex min-h-12 w-full items-center justify-between rounded-2xl border-2 border-line bg-white px-4 text-left text-[15px] font-extrabold">
            <span>🗂️ Tâches archivées ({state.archivedTasks.length})</span>
            <span aria-hidden>{showArchived ? "▲" : "▼"}</span>
          </button>
          {showArchived && (
            <>
              <p className="mt-2 text-[13px] text-mute">Créées autrefois par des caissiers. Elles ne sont plus rappelées ni affichées. Rien n&apos;est supprimé : tu peux en refaire une vraie tâche.</p>
              <ul className="mt-3 space-y-2">
                {state.archivedTasks.map((t) => (
                  <li key={t.id} className="rounded-2xl bg-white/70 p-3">
                    <p className="font-bold">{timeLabel(t)} · {t.title}</p>
                    <p className="text-[13px] text-mute">{describeTask(t)}</p>
                    <button type="button" onClick={() => duplicate(t)} className={`${small} mt-2`}>📄 En faire une nouvelle tâche</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}

/** Deux sections, entièrement pilotées par le responsable : « Tâches » (à cocher) et « Missions » (rappels quotidiens, rien à cocher). */
function TasksAndMissions() {
  const params = useSearchParams();
  const state = useAppState();
  const [view, setView] = useState<"taches" | "missions">(params.get("v") === "missions" ? "missions" : "taches");
  const pick = (v: "taches" | "missions") => {
    setView(v);
    try {
      window.history.replaceState(null, "", v === "missions" ? "/taches?v=missions" : "/taches"); // on revient sur le bon onglet
    } catch {
      /* sans gravité */
    }
  };
  const tab = (on: boolean) =>
    `min-h-12 flex-1 rounded-full text-base font-extrabold transition-colors duration-[var(--dur-fast)] ${on ? "bg-pink text-white shadow-pop" : "text-ink"}`;
  return (
    <>
      <Header title="Tâches et missions" />
      <div role="tablist" aria-label="Tâches ou missions" className="mb-5 flex gap-1 rounded-full bg-white p-1 shadow-card">
        <button type="button" role="tab" id="tab-taches" aria-selected={view === "taches"} aria-controls="panel-taches" onClick={() => pick("taches")} className={tab(view === "taches")}>
          ✅ Tâches{state ? ` (${state.tasks.length})` : ""}
        </button>
        <button type="button" role="tab" id="tab-missions" aria-selected={view === "missions"} aria-controls="panel-missions" onClick={() => pick("missions")} className={tab(view === "missions")}>
          🔔 Missions
        </button>
      </div>
      <div role="tabpanel" id={view === "taches" ? "panel-taches" : "panel-missions"} aria-labelledby={view === "taches" ? "tab-taches" : "tab-missions"}>
        {view === "taches" ? <TasksList /> : <MissionsList />}
      </div>
    </>
  );
}

export default function TasksPage() {
  return (
    <ManagerOnly>
      <Suspense fallback={<Skeleton />}>
        <TasksAndMissions />
      </Suspense>
    </ManagerOnly>
  );
}
