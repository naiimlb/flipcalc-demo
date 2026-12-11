"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Archive, Bell, BellRing, ChevronDown, ChevronUp, Copy, ListChecks, Pause, Pencil, Play, Plus, Target, Trash2, User } from "lucide-react";
import { useFlip } from "@/lib/flip";
import { cssMs } from "@/lib/splash";
import { MissionsList } from "@/components/MissionsList";
import { ManagerOnly } from "@/components/RoleGate";
import { Badge, Button, ButtonLink, EmptyState, IconButton, IconLink, PageHeader } from "@/components/ui";
import { Skeleton } from "@/components/Skeleton";
import { describeTask } from "@/lib/describe";
import { DAY_SHORT, frequencyLabel, planSortKey, TEAM_LABEL, timeLabel } from "@/lib/service";
import { updateState, useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";
import type { Task } from "@/lib/types";

function whenLabel(t: Task): string {
  if (t.date) return `le ${t.date.split("-").reverse().join("/")}`;
  if (t.days.length === 7) return "tous les jours";
  return t.days.map((d) => DAY_SHORT[d]).join(" ");
}

/** Toutes les tâches (responsable) : créer, modifier, dupliquer, mettre en pause, supprimer. Les caissiers ne les gèrent jamais. */
function TasksList() {
  const state = useAppState();
  const router = useRouter();
  const [showArchived, setShowArchived] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null); // carte en train de disparaître
  const flipRef = useFlip<HTMLUListElement>();
  if (!state) return <Skeleton />;

  const sorted = [...state.tasks].sort((a, b) => Number(a.paused) - Number(b.paused) || planSortKey(a) - planSortKey(b) || a.title.localeCompare(b.title, "fr"));
  const cashierName = (t: Task) => (t.targetUser ? "Un caissier précis" : null);

  const togglePause = (id: string) => void updateState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, paused: !t.paused } : t)) }));

  const duplicate = (t: Task) => {
    const copy: Task = { ...t, id: crypto.randomUUID(), title: `${t.title} (copie)`.slice(0, 60), archived: undefined, ownerId: undefined };
    void updateState((s) => ({ ...s, tasks: [...s.tasks, copy] }));
    showToast("Tâche dupliquée", "Tu peux maintenant modifier la copie.");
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
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <p className="max-w-xl text-small text-muted">Ce qu&apos;il y a à faire, à cocher. Toi seul(e) les crées et les modifies : elles arrivent aux caissiers selon leur planning.</p>
        <ButtonLink href="/tache/nouvelle" variant="primary" icon={Plus}>Créer une tâche</ButtonLink>
      </div>

      {sorted.length === 0 ? (
        <EmptyState icon={ListChecks} title="Aucune tâche pour l'instant" text="Crée la première : les caissiers la reçoivent selon leur planning." />
      ) : (
        <ul ref={flipRef} className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">
          {sorted.map((t, i) => (
            <li
              key={t.id}
              data-flip={t.id}
              style={i < 8 ? ({ "--i": i } as React.CSSProperties) : undefined}
              className={`flex flex-col gap-2 p-4 transition-opacity duration-[var(--dur-base)] md:flex-row md:items-center md:gap-4 ${i < 8 ? "anim-item" : ""} ${leaving === t.id ? "anim-leave" : ""} ${t.paused ? "opacity-70" : ""}`}
            >
              <Link href={`/tache/${t.id}`} className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="tnum text-heading font-semibold text-fg">{timeLabel(t)}</span>
                  {t.paused && <Badge>En pause</Badge>}
                  {cashierName(t) && <Badge tone="accent"><Target size={12} strokeWidth={1.5} aria-hidden /> {cashierName(t)}</Badge>}
                  {t.shareMode === "one" && !t.targetUser && <Badge tone="accent"><User size={12} strokeWidth={1.5} aria-hidden /> Un seul</Badge>}
                </p>
                <p className="text-body font-medium text-fg">{t.title}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-small text-muted">
                  <span>{t.category}</span>
                  <span aria-hidden>·</span>
                  <span>{whenLabel(t)}</span>
                  <span aria-hidden>·</span>
                  <span>{TEAM_LABEL[t.team]}</span>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1"><Bell aria-hidden size={13} strokeWidth={1.5} />{frequencyLabel(t)}</span>
                </p>
              </Link>
              <div className="-mx-2 flex shrink-0 items-center md:mx-0">
                <IconLink icon={Pencil} label="Modifier" href={`/tache/${t.id}`} />
                <IconButton icon={Copy} label="Dupliquer" onClick={() => duplicate(t)} />
                <IconButton icon={t.paused ? Play : Pause} label={t.paused ? "Reprendre" : "Pause"} onClick={() => togglePause(t.id)} />
                <IconButton icon={Trash2} label="Supprimer" className="hover:!text-danger" onClick={() => remove(t)} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {state.archivedTasks.length > 0 && (
        <section className="mt-8" aria-label="Tâches archivées">
          <button type="button" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)} className="flex min-h-control w-full items-center justify-between rounded-control border border-hairline bg-surface px-4 text-left text-body font-medium text-fg hover:bg-surface-2">
            <span className="inline-flex items-center gap-2"><Archive aria-hidden size={18} strokeWidth={1.5} className="text-muted" />Tâches archivées ({state.archivedTasks.length})</span>
            {showArchived ? <ChevronUp aria-hidden size={18} strokeWidth={1.5} /> : <ChevronDown aria-hidden size={18} strokeWidth={1.5} />}
          </button>
          {showArchived && (
            <>
              <p className="mt-2 text-small text-muted">Créées autrefois par des caissiers. Elles ne sont plus rappelées ni affichées. Rien n&apos;est supprimé : tu peux en refaire une vraie tâche.</p>
              <ul className="mt-3 divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">
                {state.archivedTasks.map((t) => (
                  <li key={t.id} className="flex flex-col gap-2 p-4 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <p className="text-body font-medium text-fg"><span className="tnum">{timeLabel(t)}</span> · {t.title}</p>
                      <p className="text-small text-muted">{describeTask(t)}</p>
                    </div>
                    <Button icon={Copy} onClick={() => duplicate(t)}>En faire une nouvelle tâche</Button>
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
    `inline-flex min-h-control items-center gap-2 border-b-2 px-4 text-body transition-colors duration-[var(--dur-fast)] ${on ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`;
  return (
    <div className="max-w-[1040px]">
      <PageHeader title="Tâches et missions" />
      <div role="tablist" aria-label="Tâches ou missions" className="mb-5 flex gap-1 border-b border-hairline">
        <button type="button" role="tab" id="tab-taches" aria-selected={view === "taches"} aria-controls="panel-taches" onClick={() => pick("taches")} className={tab(view === "taches")}>
          <ListChecks aria-hidden size={18} strokeWidth={1.5} />Tâches{state ? ` (${state.tasks.length})` : ""}
        </button>
        <button type="button" role="tab" id="tab-missions" aria-selected={view === "missions"} aria-controls="panel-missions" onClick={() => pick("missions")} className={tab(view === "missions")}>
          <BellRing aria-hidden size={18} strokeWidth={1.5} />Missions
        </button>
      </div>
      <div role="tabpanel" id={view === "taches" ? "panel-taches" : "panel-missions"} aria-labelledby={view === "taches" ? "tab-taches" : "tab-missions"}>
        {view === "taches" ? <TasksList /> : <MissionsList />}
      </div>
    </div>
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
