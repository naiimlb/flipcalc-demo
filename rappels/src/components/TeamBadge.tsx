import { Moon, Sun } from "lucide-react";
import type { DayPlan } from "@/lib/service";
import { Badge } from "@/components/ui";

/** Pastille de l'équipe du jour (Jour / Soir / Repos). */
export function TeamBadge({ plan }: { plan: DayPlan | null }) {
  if (!plan || plan === "-") return null;
  if (plan === "R") return <Badge>Repos</Badge>;
  return (
    <Badge tone={plan === "J" ? "warn" : "accent"}>
      {plan === "J" ? <Sun size={12} strokeWidth={1.5} aria-hidden /> : <Moon size={12} strokeWidth={1.5} aria-hidden />}
      {plan === "J" ? "Jour" : "Soir"}
    </Badge>
  );
}
