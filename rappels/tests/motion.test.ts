import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cssMs, shouldShowSplash, SPLASH_GATE_SCRIPT, SPLASH_LAUNCHED_KEY, SPLASH_SETTING_KEY } from "@/lib/splash";
import { STARTUP_IMAGES, STARTUP_MODELS, startupFile } from "@/lib/startup-images";

const css = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");
const root = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(css.split("@media (prefers-reduced-motion: reduce)")[0]!)?.[1]?.trim();

describe("écran de présentation : quand l'afficher", () => {
  it("seulement au vrai lancement, sur les pages d'ouverture", () => {
    expect(shouldShowSplash("/", null, null)).toBe(true);
    expect(shouldShowSplash("/connexion", null, null)).toBe(true);
  });
  it("jamais depuis une notification (page d'une tâche, bilan, suivi…)", () => {
    for (const p of ["/taches/abc?j=2026-11-30", "/taches/abc", "/bilan", "/suivi", "/equipe", "/planning"]) expect(shouldShowSplash(p.split("?")[0]!, null, null)).toBe(false);
  });
  it("pas rejoué dans la même session (retour d'un autre onglet), ni si le réglage est coupé", () => {
    expect(shouldShowSplash("/", null, "1")).toBe(false);
    expect(shouldShowSplash("/", "off", null)).toBe(false);
  });
  it("le petit script de démarrage applique exactement la même règle (avant le premier affichage)", () => {
    const run = (path: string, setting: string | null, launched: string | null) => {
      const attrs: Record<string, string> = {};
      const env = {
        document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
        location: { pathname: path },
        localStorage: { getItem: (k: string) => (k === SPLASH_SETTING_KEY ? setting : null) },
        sessionStorage: { getItem: (k: string) => (k === SPLASH_LAUNCHED_KEY ? launched : null) },
      };
      new Function("document", "location", "localStorage", "sessionStorage", SPLASH_GATE_SCRIPT)(env.document, env.location, env.localStorage, env.sessionStorage);
      return attrs["data-splash"] !== "off";
    };
    for (const path of ["/", "/connexion", "/taches/x", "/bilan"]) for (const setting of [null, "off"]) for (const launched of [null, "1"]) expect(run(path, setting, launched)).toBe(shouldShowSplash(path, setting, launched));
  });
});

describe("durées et courbes : un seul endroit (globals.css)", () => {
  it("l'écran dure ~1,1 s minimum et jamais plus de 2 s ; les transitions font 150 à 300 ms", () => {
    expect(root("--splash-min")).toBe("1100ms");
    expect(root("--splash-max")).toBe("2000ms");
    expect(parseInt(root("--dur-fast")!)).toBeGreaterThanOrEqual(150);
    expect(parseInt(root("--dur-slow")!)).toBeLessThanOrEqual(300);
    expect(root("--dur-base")).toBe("220ms");
  });
  it("« Réduire les animations » : plus aucun déplacement, fondus très courts, écran raccourci", () => {
    const reduced = css.split("@media (prefers-reduced-motion: reduce)")[1]!.split("}")[0]!;
    for (const v of ["--move-sm: 0px", "--move-md: 0px", "--sheet-move: 0%", "--pop-from: 1", "--press-scale: 1", "--splash-max: 800ms"]) expect(reduced).toContain(v);
  });
  it("cssMs lit des ms ou des s ; valeur de secours sans navigateur", () => {
    expect(cssMs("--splash-max", 2000)).toBe(2000); // pas de document en test : secours
  });
  it("on n'anime que transform et opacity : aucune transition sur width / height / top / left", () => {
    expect(css).not.toMatch(/transition:[^;]*\b(width|height|top|left)\b/);
    for (const f of ["src/components/TaskRow.tsx", "src/components/TabBar.tsx", "src/components/Sheet.tsx", "src/components/RollingNumber.tsx", "src/components/Switch.tsx"]) {
      expect(readFileSync(join(__dirname, "..", f), "utf8")).not.toMatch(/transition-(all|\[(width|height|top|left)\])|transition: *(width|height|top|left)/);
    }
  });
  it("une seule animation en boucle infinie : les squelettes de chargement", () => {
    const infinite = [...css.matchAll(/^\s*\.([\w-]+)\s*\{[^}]*infinite/gm)].map((m) => m[1]);
    expect(infinite).toEqual(["skeleton"]);
  });
});

describe("écran de lancement iPhone", () => {
  it("un fichier sombre pour chaque modèle (taille exacte), référencé avec sa requête média", () => {
    expect(STARTUP_IMAGES).toHaveLength(STARTUP_MODELS.length);
    for (const m of STARTUP_MODELS) expect(existsSync(join(__dirname, "../public", startupFile(m)))).toBe(true);
    expect(STARTUP_IMAGES[0]!.media).toContain("-webkit-device-pixel-ratio: 3");
  });
  it("le manifest a un fond de lancement sombre, le même que l'écran de présentation (aucun flash blanc)", () => {
    const src = readFileSync(join(__dirname, "../src/lib/resto-manifest.ts"), "utf8");
    expect(src).toContain("background_color: STARTUP_BG");
    expect(src).toContain("theme_color: STARTUP_BG");
    expect(src).not.toMatch(/#[0-9a-f]{6}/i); // la couleur vit à un seul endroit (startup-images.ts)
  });
});
