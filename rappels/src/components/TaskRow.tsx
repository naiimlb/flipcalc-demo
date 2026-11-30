import Link from "next/link";
import { formatDuration, formatTime, frequencyLabel, type PlannedTask } from "@/lib/service";
import { CATEGORY_EMOJI } from "@/lib/types";
import { useReverted } from "@/lib/revert";

type Props = {
  planned: PlannedTask;
  done: boolean;
  /** Retard en ms (> 0) si la tâche est en retard. */
  lateBy: number;
  onToggle: () => void;
  /** Mode « un seul s'en occupe » : prénom du collègue qui a pris la tâche (elle est alors grisée, sans rappel). */
  takenBy?: string;
  /** Refusée / transmise / abandonnée : la tâche est grisée avec ce libellé et ne compte plus. */
  outcomeLabel?: string;
  /** Rang dans la liste : les premières cartes apparaissent avec un très léger décalage. */
  index?: number;
};

const STAGGERED = 8; // au-delà, pas d'animation d'entrée (jamais de ralentissement)

export function TaskRow({ planned: { task, afterMidnight, key }, done, lateBy, onToggle, takenBy, outcomeLabel, index }: Props) {
  const late = !done && !takenBy && !outcomeLabel && lateBy > 0;
  const locked = !!takenBy || !!outcomeLabel;
  const date = key.split("@")[1] ?? "";
  const reverted = useReverted(key);
  const animated = index !== undefined && index < STAGGERED;
  return (
    <li
      data-flip={key}
      style={animated ? ({ "--i": index } as React.CSSProperties) : undefined}
      className={`relative overflow-hidden rounded-3xl bg-white shadow-card ${animated ? "anim-item" : ""}`}
    >
      {/* Fond rose « en retard » : il apparaît et disparaît en fondu (opacity). */}
      <span aria-hidden className={`absolute inset-0 bg-pink transition-opacity duration-[var(--dur-base)] ease-[var(--ease-soft)] ${late ? "opacity-100" : "opacity-0"}`} />
      {/* Retour en arrière d'une case (enregistrement refusé) : léger voile clair. */}
      {reverted && <span aria-hidden className="veil absolute inset-0 bg-pink-soft" />}
      <div className={`relative flex items-stretch gap-3 p-3 transition-opacity duration-[var(--dur-base)] ease-[var(--ease-soft)] ${locked ? "opacity-60" : done ? "opacity-65" : "opacity-100"}`}>
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          // Une tâche refusée, transmise, abandonnée ou prise par un collègue ne se coche pas par erreur : on la rouvre depuis sa page.
          disabled={locked}
          aria-label={locked ? `${task.title} : ${outcomeLabel ?? "prise par un collègue"}, ouvre la tâche pour la reprendre` : `${done ? "Décocher" : "Cocher"} : ${task.title}`}
          onClick={onToggle}
          className={`flex size-14 shrink-0 items-center justify-center self-center rounded-2xl ${locked ? "opacity-40" : ""}`}
        >
          <span className={`relative flex size-9 items-center justify-center rounded-xl border-[3px] ${late ? "border-white bg-white/20" : "border-ink/80 bg-white"}`}>
            {/* La case se remplit avec un petit « pop » (transform + opacity). */}
            <span
              aria-hidden
              className="absolute -inset-[3px] rounded-xl bg-pink transition-[transform,opacity] duration-[var(--dur-base)] ease-[var(--ease-pop)]"
              style={{ transform: done ? "none" : "scale(var(--pop-from))", opacity: done ? 1 : 0 }}
            />
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="#fff"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
              className="relative transition-[transform,opacity] duration-[var(--dur-base)] ease-[var(--ease-pop)]"
              style={{ transform: done ? "none" : "scale(var(--pop-from))", opacity: done ? 1 : 0, transitionDelay: done ? "50ms" : "0ms" }}
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
        </button>

        <Link href={`/taches/${task.id}?j=${date}`} className="min-w-0 flex-1 py-1" aria-label={`Ouvrir : ${task.title}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`text-xl font-extrabold tabular-nums ${late ? "text-white" : done ? "text-mute" : "text-pink-deep"}`}>
              {formatTime(task.time)}
            </span>
            {afterMidnight && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${late ? "bg-white/25" : "bg-ink text-white"}`}>🌙 nuit</span>
            )}
            {task.isTest && <span className="rounded-full bg-pink-soft px-2 py-0.5 text-[11px] font-bold text-pink-deep">🧪 Test</span>}
            {outcomeLabel && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-white">{outcomeLabel}</span>}
            {task.transferOnly && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${late ? "bg-white/25" : "bg-pink-soft text-pink-deep"}`}>📥 Transmise</span>}
            {takenBy && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-white">🙌 {takenBy} s&apos;en occupe</span>}
            {late && <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold uppercase text-pink-deep">En retard · {formatDuration(lateBy)}</span>}
          </div>
          {/* Le titre se barre progressivement, de gauche à droite (voir .strike dans globals.css). */}
          <p className={`text-[17px] font-bold leading-snug transition-colors duration-[var(--dur-base)] ${done ? "text-mute" : ""}`}>
            <span className={`strike ${done ? "on" : ""}`}>{task.title}</span>
          </p>
          <p className={`mt-0.5 text-[13px] font-medium ${late ? "text-white/90" : "text-mute"}`}>
            {CATEGORY_EMOJI[task.category]} {task.category} · 🔔 {frequencyLabel(task)}
          </p>
          {outcomeLabel && !takenBy && <p className="mt-1 text-[13px] font-semibold text-pink-deep">Touche pour ouvrir la tâche et la reprendre.</p>}
          {task.note && !done && <p className={`mt-1 text-[13px] leading-snug ${late ? "text-white/90" : "text-ink/70"}`}>{task.note}</p>}
        </Link>
      </div>
    </li>
  );
}
