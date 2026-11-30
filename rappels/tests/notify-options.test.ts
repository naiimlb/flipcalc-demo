import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOTIFICATION_OPTIONS, VIBRATE_PATTERN } from "@/lib/notify-options";

describe("notifications : vibration", () => {
  const sw = readFileSync(join(__dirname, "../public/sw.js"), "utf8");
  it("le service worker (push) et l'app utilisent le même motif de vibration", () => {
    expect(sw).toContain(`const VIBRATE = [${VIBRATE_PATTERN.join(", ")}];`);
    expect(sw).toContain("vibrate: VIBRATE");
    expect(NOTIFICATION_OPTIONS.vibrate).toEqual(VIBRATE_PATTERN);
  });
  it("une notification n'est jamais silencieuse, re-sonne à chaque répétition et reste affichée", () => {
    expect(sw).toContain("silent: false");
    expect(sw).toContain("renotify: !!data.tag");
    expect(sw).toContain("requireInteraction: true");
    expect(NOTIFICATION_OPTIONS.silent).toBe(false);
  });
  it("le serveur envoie en priorité haute (réveille le téléphone tout de suite)", () => {
    for (const f of ["src/app/api/push/tick/route.ts", "src/app/api/test/push/route.ts"]) expect(readFileSync(join(__dirname, "..", f), "utf8")).toContain('urgency: "high"');
  });
});
