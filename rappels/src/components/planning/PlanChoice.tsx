"use client";

import type { DayPlan, PlanLetter } from "@/lib/service";
import { Chip, Icon } from "@/components/ui";
import { PLAN_ICON, PLAN_ORDER, PLAN_WORD } from "./planStyle";

/** Jour / Soir / Repos : trois choix égaux, ≥ 44 px. Le choix actif est repéré par aria-pressed et le fond d'accent léger. */
export function PlanChoice({ value, onPick, label, disabled }: { value: DayPlan | null; onPick: (v: PlanLetter) => void; label: string; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={label}>
      {PLAN_ORDER.map((l) => (
        <Chip key={l} on={value === l} disabled={disabled} onClick={() => onPick(l)} className="!min-h-11 !px-2">
          <Icon icon={PLAN_ICON[l]} size={16} />
          {PLAN_WORD[l]}
        </Chip>
      ))}
    </div>
  );
}
