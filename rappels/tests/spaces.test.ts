import { describe, expect, it } from "vitest";
import { clientCookieOptions, cookieOptionsOf, isSessionCookieOf, sessionNameOf, spaceOfPath } from "@/lib/space";
import { SESSION_MAX_AGE, SUPER_MAX_AGE, SUPER_SESSION_NAME } from "@/lib/session-cookies";

// L'app des restos et l'espace super admin sont deux espaces séparés : chacun a sa propre session (son cookie).
describe("deux espaces séparés : restos et super admin", () => {
  it("reconnaît l'espace d'une adresse", () => {
    for (const p of ["/super", "/super/", "/super/restos", "/super/entree", "/api/super/entree", "/api/super/sortie"]) expect(spaceOfPath(p)).toBe("super");
    for (const p of ["/", "/connexion", "/admin", "/admin/restos", "/taches", "/r/hb", "/supervision", "/superbe", "/api/push/tick"]) expect(spaceOfPath(p)).toBe("resto");
  });
  it("la session du super admin a son propre nom et une durée courte ; celle des restos garde le nom par défaut et 400 jours", () => {
    expect(sessionNameOf("super")).toBe(SUPER_SESSION_NAME);
    expect(sessionNameOf("resto")).toBeUndefined();
    expect(clientCookieOptions("super")).toMatchObject({ name: SUPER_SESSION_NAME, maxAge: SUPER_MAX_AGE });
    expect("name" in clientCookieOptions("resto")).toBe(false);
    expect(cookieOptionsOf("resto").maxAge).toBe(SESSION_MAX_AGE);
    expect(SUPER_MAX_AGE).toBeLessThan(SESSION_MAX_AGE);
  });
  it("chaque espace ne voit que SON cookie de session", () => {
    const resto = ["sb-abcd-auth-token", "sb-abcd-auth-token.0", "sb-abcd-auth-token.1"];
    const sup = [SUPER_SESSION_NAME, `${SUPER_SESSION_NAME}.0`];
    for (const c of resto) { expect(isSessionCookieOf("resto", c)).toBe(true); expect(isSessionCookieOf("super", c)).toBe(false); }
    for (const c of sup) { expect(isSessionCookieOf("super", c)).toBe(true); expect(isSessionCookieOf("resto", c)).toBe(false); }
    for (const c of ["hb-resto", "hb-theme", "other"]) { expect(isSessionCookieOf("resto", c)).toBe(false); expect(isSessionCookieOf("super", c)).toBe(false); }
  });
});
