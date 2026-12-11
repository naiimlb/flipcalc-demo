"use client";

import { useBrand } from "@/lib/brand-store";

/** Carte façon notification iOS : icône de l'app, titre de la tâche, heure. */
export function NotificationCard({ title, body, when = "maintenant" }: { title: string; body: string; when?: string }) {
  const brand = useBrand();
  return (
    <div className="flex gap-3 rounded-card border border-hairline bg-surface p-3 shadow-float">
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-control bg-accent text-caption font-semibold text-on-accent"
      >
        {brand.sigle}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-body font-medium leading-tight text-fg">{title}</p>
          <span className="shrink-0 text-caption text-subtle">{when}</span>
        </div>
        <p className="mt-0.5 text-small leading-snug text-muted">{body}</p>
      </div>
    </div>
  );
}
