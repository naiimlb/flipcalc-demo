import type { ElementType, ReactNode } from "react";

/** Carte : fond de surface, bordure fine, peu arrondie. Aucune ombre. */
export function Card({ as: Tag = "div", pad = true, className = "", children, ...rest }: { as?: ElementType; pad?: boolean; className?: string; children: ReactNode } & Record<string, unknown>) {
  return (
    <Tag className={`rounded-card border border-hairline bg-surface ${pad ? "p-4 md:p-5" : ""} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** En-tête de carte : titre, sous-titre et action à droite. */
export function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-heading font-semibold text-fg">{title}</h2>
        {subtitle && <p className="text-small text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
