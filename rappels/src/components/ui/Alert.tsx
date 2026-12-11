import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

export type AlertTone = "info" | "warn" | "danger" | "ok";
const STYLE: Record<AlertTone, { box: string; icon: string; glyph: typeof Info }> = {
  info: { box: "border-hairline bg-surface-2", icon: "text-muted", glyph: Info },
  warn: { box: "border-warn/30 bg-warn/10", icon: "text-warn", glyph: AlertTriangle },
  danger: { box: "border-danger/30 bg-danger/10", icon: "text-danger", glyph: OctagonAlert },
  ok: { box: "border-ok/30 bg-ok/10", icon: "text-ok", glyph: CheckCircle2 },
};

/** Alerte en ligne, discrète : icône colorée, texte lisible (couleur de texte normale), fond à peine teinté. */
export function Alert({ tone = "info", title, children, action }: { tone?: AlertTone; title?: string; children?: ReactNode; action?: ReactNode }) {
  const s = STYLE[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`flex items-start gap-3 rounded-control border px-3 py-2.5 ${s.box}`}>
      <Icon icon={s.glyph} className={`mt-0.5 ${s.icon}`} />
      <div className="min-w-0 flex-1 text-small text-fg">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={title ? "mt-0.5 text-muted" : ""}>{children}</div>}
      </div>
      {action}
    </div>
  );
}
