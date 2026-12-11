import { BedDouble, Moon, Sun, type LucideIcon } from "lucide-react";
import type { PlanLetter } from "@/lib/service";

/** Libellés, icônes et teintes des trois équipes du planning, définis une seule fois. */
export const PLAN_WORD: Record<PlanLetter, string> = { J: "Jour", S: "Soir", R: "Repos" };
export const PLAN_ICON: Record<PlanLetter, LucideIcon> = { J: Sun, S: Moon, R: BedDouble };
export const PLAN_ORDER: PlanLetter[] = ["J", "S", "R"];

/** Cellule du planning d'équipe : teinte douce par équipe ; non rempli = pointillés d'alerte. */
export const PLAN_CELL: Record<PlanLetter | "-", string> = {
  J: "border-warn/30 bg-warn/10 text-warn",
  S: "border-accent/30 bg-accent/10 text-accent-ink",
  R: "border-hairline bg-surface-2 text-subtle",
  "-": "border-dashed border-warn/60 bg-transparent text-warn",
};
