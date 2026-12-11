import Link from "next/link";
import { Bell, Check, FlaskConical, HandHelping, Inbox, Moon } from "lucide-react";
import { formatDuration, frequencyLabel, timeLabel, type PlannedTask } from "@/lib/service";
import { useReverted } from "@/lib/revert";
import { Badge } from "@/components/ui";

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
      className={`relative overflow-hidden rounded-card border bg-surface transition-colors duration-[var(--dur-base)] ${late ? "border-danger/40" : "border-hairline"} ${animated ? "anim-item" : ""}`}
    >
      {/* Retour en arrière d'une case (enregistrement refusé) : léger voile. */}
      {reverted && <span aria-hidden className="veil absolute inset-0 bg-accent/10" />}
      <div className={`relative flex items-stretch gap-1 pr-3 transition-opacity duration-[var(--dur-base)] ease-[var(--ease-soft)] ${locked ? "opacity-60" : done ? "opacity-70" : "opacity-100"}`}>
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          // Une tâche refusée, transmise, abandonnée ou prise par un collègue ne se coche pas par erreur : on la rouvre depuis sa page.
          disabled={locked}
          aria-label={locked ? `${task.title} : ${outcomeLabel ?? "prise par un collègue"}, ouvre la tâche pour la reprendre` : `${done ? "Décocher" : "Cocher"} : ${task.title}`}
          onClick={onToggle}
          className={`flex w-14 shrink-0 items-center justify-center self-stretch ${locked ? "opacity-40" : ""}`}
        >
          <span className={`relative flex size-6 items-center justify-center rounded-control border ${late ? "border-danger" : "border-hairline-strong"} bg-surface-2`}>
            {/* La case se remplit avec un petit « pop » (transform + opacity). */}
            <span
              aria-hidden
              className="absolute -inset-px rounded-control bg-accent transition-[transform,opacity] duration-[var(--dur-base)] ease-[var(--ease-pop)]"
              style={{ transform: done ? "none" : "scale(var(--pop-from))", opacity: done ? 1 : 0 }}
            />
            <Check
              aria-hidden
              size={16}
              strokeWidth={2.25}
              className="relative text-on-accent transition-[transform,opacity] duration-[var(--dur-base)] ease-[var(--ease-pop)]"
              style={{ transform: done ? "none" : "scale(var(--pop-from))", opacity: done ? 1 : 0, transitionDelay: done ? "50ms" : "0ms" }}
            />
          </span>
        </button>

        <Link href={`/taches/${task.id}?j=${date}`} className="min-w-0 flex-1 py-3" aria-label={`Ouvrir : ${task.title}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`tnum text-heading font-semibold ${late ? "text-danger" : done ? "text-subtle" : "text-fg"}`}>{timeLabel(task)}</span>
            {afterMidnight && <Badge><Moon size={12} strokeWidth={1.5} aria-hidden /> Nuit</Badge>}
            {task.isTest && <Badge tone="accent"><FlaskConical size={12} strokeWidth={1.5} aria-hidden /> Test</Badge>}
            {outcomeLabel && <Badge>{outcomeLabel}</Badge>}
            {task.transferOnly && <Badge tone="accent"><Inbox size={12} strokeWidth={1.5} aria-hidden /> Transmise</Badge>}
            {takenBy && <Badge><HandHelping size={12} strokeWidth={1.5} aria-hidden /> {takenBy} s&apos;en occupe</Badge>}
            {late && <Badge tone="danger">En retard · {formatDuration(lateBy)}</Badge>}
          </div>
          {/* Le titre se barre progressivement, de gauche à droite (voir .strike dans globals.css). */}
          <p className={`mt-0.5 text-body font-medium transition-colors duration-[var(--dur-base)] ${done ? "text-subtle" : "text-fg"}`}>
            <span className={`strike ${done ? "on" : ""}`}>{task.title}</span>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-small text-muted">
            <span>{task.category}</span>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1"><Bell aria-hidden size={13} strokeWidth={1.5} />{frequencyLabel(task)}</span>
          </p>
          {outcomeLabel && !takenBy && <p className="mt-1 text-small text-accent-ink">Touche pour ouvrir la tâche et la reprendre.</p>}
          {task.note && !done && <p className="mt-1 text-small text-muted">{task.note}</p>}
        </Link>
      </div>
    </li>
  );
}
