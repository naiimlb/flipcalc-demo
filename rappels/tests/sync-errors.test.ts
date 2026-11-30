import { describe, expect, it } from "vitest";
import { isAuthFailure, isNetworkFailure, journalLine, techFrom, techReport, userMessage } from "@/lib/sync-errors";

const base = { op: "cocher une tâche", table: "task_done", taskId: "ffa5c182-b80a-4be5-b823-efcb02803f11", userId: "9ae6f041", now: new Date("2026-11-30T10:55:30Z") };

describe("erreurs d'enregistrement : honnêtes, jamais « vérifie ta connexion » à tort", () => {
  it("le cas réel : 403 / 42501 « permission denied » n'est PAS un problème de réseau", () => {
    const t = techFrom({ message: "permission denied for table task_done", code: "42501" }, { ...base, status: 403, online: true });
    expect(isNetworkFailure(t)).toBe(false);
    expect(userMessage(t)).toEqual({ title: "⚠️ Pas enregistré", body: "Impossible d'enregistrer. Réessaie." });
    expect(JSON.stringify(userMessage(t))).not.toMatch(/connexion/i);
  });

  it("vraie coupure : navigateur hors ligne, ou requête sans réponse HTTP (« Failed to fetch »)", () => {
    expect(isNetworkFailure(techFrom({ message: "boom" }, { ...base, online: false }))).toBe(true);
    expect(isNetworkFailure(techFrom({ message: "TypeError: Failed to fetch" }, { ...base, online: true }))).toBe(true);
    expect(isNetworkFailure(techFrom({ message: "TypeError: Load failed" }, { ...base, online: true }))).toBe(true); // Safari / iPhone
    expect(userMessage(techFrom({ message: "TypeError: Failed to fetch" }, { ...base, online: true }))).toBeNull(); // mise en file d'attente : pas d'alerte
  });

  it("le serveur a répondu (même 500) : ce n'est pas le réseau", () => {
    expect(isNetworkFailure(techFrom({ message: "Failed to fetch" }, { ...base, status: 500, online: true }))).toBe(false);
    expect(isNetworkFailure(techFrom({ message: "duplicate key", code: "23505" }, { ...base, status: 409, online: true }))).toBe(false);
  });

  it("session expirée : message dédié", () => {
    const t = techFrom({ message: "JWT expired", code: "PGRST301" }, { ...base, status: 401, online: true });
    expect(isAuthFailure(t)).toBe(true);
    expect(userMessage(t)?.title).toBe("🔒 Session expirée");
  });

  it("ligne de journal ≤ 300 caractères, avec code, table, HTTP et tâche", () => {
    const t = techFrom({ message: "permission denied for table task_done", code: "42501" }, { ...base, status: 403, online: true });
    const l = journalLine(t);
    expect(l).toContain("cocher une tâche");
    expect(l).toContain("table task_done");
    expect(l).toContain("HTTP 403");
    expect(l).toContain("code 42501");
    expect(l).toContain("tâche ffa5c182");
    expect(journalLine({ ...t, message: "x".repeat(900) }).length).toBeLessThanOrEqual(300);
  });

  it("rapport copiable : tout ce qu'il faut pour diagnostiquer", () => {
    const r = techReport(techFrom({ message: "permission denied for table task_done", code: "42501", hint: "grant" }, { ...base, status: 403, online: true }), { prenom: "Naïm", appVersion: "abc1234" });
    for (const part of ["cocher une tâche", "task_done", "HTTP : 403", "Code : 42501", "permission denied", "ffa5c182-b80a-4be5-b823-efcb02803f11", "Naïm", "oui", "abc1234", "2026-11-30T10:55:30.000Z"]) expect(r).toContain(part);
  });
});
