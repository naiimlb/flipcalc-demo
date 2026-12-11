import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stripEmoji } from "@/lib/toast";

// L'interface n'a aucun emoji (icônes Lucide à la place). Seuls les TEXTES de notification (push, aperçus, messages
// de test) en gardent : ils sont listés ici, un par un, avec leur raison.
const NOTIFICATION_TEXT = new Set([
  "src/lib/notification-text.ts", // titres des notifications push
  "src/lib/missions.ts", // notification d'une mission
  "src/lib/sync-errors.ts", // texte du message d'erreur (affiché sans emoji par Toast)
  "src/lib/sharing.ts", // idem
  "src/lib/task-actions.ts", // idem
  "src/components/TestNotification.tsx", // notification de test envoyée au téléphone
  "src/app/api/test/push/route.ts", // push de test
  "src/lib/testmode/suite-db.ts", // mode test : tâches marquées 🧪 et textes attendus
  "src/lib/testmode/suite-pure.ts",
  "src/lib/testmode/runner.ts",
]);
const EMOJI = /\p{Extended_Pictographic}/u;

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|css)$/.test(n)) out.push(p);
  }
  return out;
}

describe("aucun emoji dans l'interface", () => {
  it("les fichiers de src n'en contiennent pas, hors textes de notification listés", () => {
    const bad = walk("src").filter((f) => !NOTIFICATION_TEXT.has(f.replace(/\\/g, "/")) && EMOJI.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("le bandeau d'information affiche ses messages sans emoji", () => {
    expect(stripEmoji("⚠️ Pas enregistré")).toBe("Pas enregistré");
    expect(stripEmoji("🙌 Léa s'en occupe déjà")).toBe("Léa s'en occupe déjà");
    expect(stripEmoji("Journée enregistrée")).toBe("Journée enregistrée");
  });
});
