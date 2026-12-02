import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(__dirname, "../src/components/TabBar.tsx"), "utf8");
const tabsOf = (name: string) => (new RegExp(`const ${name}: Tab\\[\\] = \\[(.*)\\];`).exec(src)?.[1] ?? "").split(/,\s*(?=\{|T_)/).filter(Boolean);

describe("barre du bas : 5 onglets au plus, Paie toujours à un toucher", () => {
  it("caissier : 5 onglets dont Paie", () => {
    const t = tabsOf("CASHIER_TABS");
    expect(t.length).toBeLessThanOrEqual(5);
    expect(t).toContain("T_PAY");
  });
  it("responsable : 5 onglets dont Gestion (suivi, tâches, planning équipe, test) et Paie", () => {
    const t = tabsOf("MANAGER_TABS");
    expect(t.length).toBeLessThanOrEqual(5);
    expect(t).toContain("T_PAY");
    expect(t).toContain("T_MANAGE");
    const hub = readFileSync(join(__dirname, "../src/app/gestion/page.tsx"), "utf8");
    for (const href of ["/suivi", "/taches", "/equipe", "/test", "/planning"]) expect(hub).toContain(`href: "${href}"`);
  });
  it("l'onglet Gestion reste actif sur les écrans qu'il regroupe", () => {
    for (const p of ["/gestion", "/taches", "/equipe", "/suivi", "/test", "/planning", "/semaine"]) expect(src).toContain(`"${p}"`);
  });
});
