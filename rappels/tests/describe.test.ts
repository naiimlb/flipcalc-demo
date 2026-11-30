import { describe, expect, it } from "vitest";
import { describeTask, whenText } from "@/lib/describe";

const base = { days: [0, 1, 2, 3, 4, 5, 6], team: "soir" as const, time: "22:30", remind: 0, untilDone: true, shareMode: "each" as const };

describe("aperçu clair d'une tâche (responsable)", () => {
  it("l'exemple du cahier des charges", () => {
    expect(describeTask({ ...base, repeatEvery: 30, endTime: "23:30" }, undefined)).toContain("Tous les jours, équipe soir, à 22h30. Rappel toutes les 30 min jusqu'à ce que ce soit fait");
  });
  it("une seule date, une seule fois", () => {
    const s = describeTask({ ...base, days: [3], date: "2026-11-26", team: "jour", time: "12:00", remind: 5 });
    expect(s).toBe("Le jeudi 26 novembre, équipe jour, à 12h00. Un seul rappel, 5 min avant. Chacun la fait.");
  });
  it("jours précis et noms au pluriel", () => {
    expect(whenText({ days: [0, 3] })).toBe("Chaque lundi et jeudi");
    expect(whenText({ days: [0, 2, 4] })).toBe("Chaque lundi, mercredi et vendredi");
    expect(whenText({ days: [5] })).toBe("Chaque samedi");
  });
  it("un caissier précis, ou « un seul s'en occupe »", () => {
    expect(describeTask({ ...base, team: "both" }, "Léa")).toContain("pour Léa, quel que soit son service");
    expect(describeTask({ ...base, shareMode: "one" })).toContain("Un seul s'en occupe");
    expect(describeTask({ ...base, shareMode: "one" }, "Léa")).not.toContain("Un seul s'en occupe");
  });
  it("fréquence : toutes les heures, fenêtre sans « jusqu'à fait »", () => {
    const s = describeTask({ ...base, repeatEvery: 60, endTime: "01:00", untilDone: false });
    expect(s).toContain("Rappel toutes les heures jusqu'à 01h00.");
  });
});
