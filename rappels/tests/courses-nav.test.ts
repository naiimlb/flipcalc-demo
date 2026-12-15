// Menu : Courses n'apparaît que si le module est ouvert à la personne (module allumé, et responsable ou accès donné).
import { describe, expect, it } from "vitest";
import { navGroups } from "../src/components/nav";

const hrefs = (role: "responsable" | "caissier", stock: boolean, courses?: boolean) => navGroups(role, stock, courses).flatMap((g) => g.items.map((i) => i.href));

describe("menu Courses", () => {
  it("caché par défaut, pour tout le monde", () => {
    expect(hrefs("responsable", true)).not.toContain("/courses");
    expect(hrefs("caissier", true)).not.toContain("/courses");
  });
  it("affiché quand le module est ouvert à la personne, sans dépendre du stock", () => {
    expect(hrefs("responsable", false, true)).toContain("/courses");
    expect(hrefs("caissier", false, true)).toContain("/courses");
  });
  it("un raccourci clavier unique", () => {
    const keys = navGroups("responsable", true, true).flatMap((g) => g.items.map((i) => i.key)).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
