import type { ReactNode } from "react";
import { Icon, type LucideIcon } from "./Icon";

/** État vide soigné : une icône fine, une phrase claire, une action. */
export function EmptyState({ icon, title, text, children }: { icon: LucideIcon; title: string; text?: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center rounded-card border border-dashed border-hairline-strong px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted">
        <Icon icon={icon} size={20} />
      </span>
      <p className="mt-3 text-heading font-semibold text-fg">{title}</p>
      {text && <p className="mt-1 max-w-sm text-body text-muted">{text}</p>}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
