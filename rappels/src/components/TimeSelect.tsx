"use client";

// Heures proposées : de 10h (ouverture de caisse) à 01h55, la journée de service finit à 2h.
const HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const pad = (n: number) => String(n).padStart(2, "0");
const field = "w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold min-h-12 focus:border-pink";

/** Deux listes (heure / minutes) pour choisir une heure de la journée de service. */
export function TimeSelect({ legend, value, onChange }: { legend: string; value: string; onChange: (v: string) => void }) {
  const [h = "11", m = "00"] = value.split(":");
  // Une ancienne tâche peut avoir une heure hors des nouveaux horaires : on la garde sélectionnable.
  const hours = HOURS.includes(Number(h)) ? HOURS : [...HOURS, Number(h)];
  return (
    <div className="flex items-center gap-2">
      <select aria-label={`${legend} : heure`} value={Number(h)} onChange={(e) => onChange(`${pad(Number(e.target.value))}:${m}`)} className={field}>
        {hours.map((x) => (
          <option key={x} value={x}>{pad(x)} h</option>
        ))}
      </select>
      <span className="text-2xl font-extrabold">:</span>
      <select aria-label={`${legend} : minutes`} value={Number(m)} onChange={(e) => onChange(`${h}:${pad(Number(e.target.value))}`)} className={field}>
        {MINUTES.map((x) => (
          <option key={x} value={x}>{pad(x)}</option>
        ))}
      </select>
    </div>
  );
}

