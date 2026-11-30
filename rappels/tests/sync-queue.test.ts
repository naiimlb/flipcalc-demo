// Le store (écran + écriture en arrière-plan) : mise à jour optimiste, file d'attente en cas de VRAIE coupure réseau,
// retour en arrière + message honnête quand le serveur refuse, et erreur technique notée.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  calls: [] as { table: string; method: string; payload?: unknown; opts?: unknown }[],
  rpcs: [] as { fn: string; args: unknown }[],
  /** Réponse du faux serveur pour l'écriture de task_done : "ok" | "network" | "denied". */
  doneBehavior: "ok" as "ok" | "network" | "denied",
  serverDone: [] as { task_id: string; service_date: string }[],
}));

vi.mock("@/lib/supabase", () => {
  const TASK = { id: "t1", user_id: "boss", assigned_by: null, title: "Prise de température", category: "Autre", at_time: "12:00", days: [0, 1, 2, 3, 4, 5, 6], once_date: null, team: "both", remind: 0, repeat_every: null, end_time: null, until_done: true, paused: false, note: null, share_mode: "each", target_user: null, archived: false, is_test: false, created_at: "2026-11-01T00:00:00Z" };
  const read = (table: string) => {
    if (table === "tasks") return [TASK];
    if (table === "task_done") return h.serverDone;
    if (table === "settings") return { default_remind: 5, notify: true, handover_min: 1110, schedule: "SSSSSSS", bilan_lead_min: 15, manager_notify: true };
    return [];
  };
  const builder = (table: string) => {
    let method = "select";
    let payload: unknown;
    let opts: unknown;
    const run = async () => {
      h.calls.push({ table, method, payload, opts });
      if (method === "select") return { data: read(table), error: null, status: 200 };
      if (table === "task_done" && method === "upsert") {
        if (h.doneBehavior === "network") throw new TypeError("Failed to fetch");
        if (h.doneBehavior === "denied") return { data: null, error: { message: "permission denied for table task_done", code: "42501" }, status: 403 };
        for (const r of payload as { task_id: string; service_date: string }[]) h.serverDone.push({ task_id: r.task_id, service_date: r.service_date });
      }
      return { data: null, error: null, status: 201 };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      gte: () => b,
      eq: () => b,
      in: () => b,
      maybeSingle: async () => ({ data: (await run()).data, error: null, status: 200 }),
      upsert: (p: unknown, o: unknown) => ((method = "upsert"), (payload = p), (opts = o), b),
      insert: (p: unknown) => ((method = "insert"), (payload = p), b),
      update: (p: unknown) => ((method = "update"), (payload = p), b),
      delete: () => ((method = "delete"), b),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => run().then(ok, ko),
    };
    return b;
  };
  return {
    getSupabase: () => ({
      from: builder,
      rpc: async (fn: string, args: unknown) => {
        h.rpcs.push({ fn, args });
        return { data: fn === "get_handover" ? 1110 : [], error: null, status: 200 };
      },
    }),
  };
});

import { getState, loadStore, flushPending, pendingCount, updateState } from "@/lib/store";
import { peekToast, hideToast } from "@/lib/toast";

const profile = { id: "lea", email: "l@hb.fr", prenom: "Léa", role: "caissier" as const };
const KEY = "t1@2026-11-30";
const doneCalls = () => h.calls.filter((c) => c.table === "task_done" && c.method === "upsert");

beforeEach(async () => {
  vi.useFakeTimers();
  h.calls.length = 0;
  h.rpcs.length = 0;
  h.serverDone.length = 0;
  h.doneBehavior = "ok";
  hideToast();
  await loadStore(profile);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("cocher une tâche : écran immédiat, puis base", () => {
  it("enregistré : la case reste cochée, écriture « ON CONFLICT DO NOTHING », aucun message d'erreur", async () => {
    const ok = await updateState((s) => ({ ...s, done: { ...s.done, [KEY]: true } }));
    expect(ok).toBe(true);
    expect(getState()!.done[KEY]).toBe(true);
    expect(doneCalls()).toHaveLength(1);
    expect(doneCalls()[0]!.opts).toMatchObject({ onConflict: "task_id,service_date,user_id", ignoreDuplicates: true });
    expect(doneCalls()[0]!.payload).toEqual([{ task_id: "t1", service_date: "2026-11-30", user_id: "lea" }]);
    expect(peekToast()).toBeNull();
    expect(pendingCount()).toBe(0);
  });

  it("serveur qui REFUSE (403 / 42501) : retour en arrière, message honnête SANS « connexion », erreur technique journalisée", async () => {
    h.doneBehavior = "denied";
    const ok = await updateState((s) => ({ ...s, done: { ...s.done, [KEY]: true } }));
    expect(ok).toBe(false);
    expect(peekToast()).toMatchObject({ title: "⚠️ Pas enregistré", body: "Impossible d'enregistrer. Réessaie." });
    expect(peekToast()!.body).not.toMatch(/connexion/i);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(getState()!.done[KEY]).toBeUndefined(); // la case revient en arrière seulement parce que l'enregistrement a vraiment échoué
    await vi.advanceTimersByTimeAsync(5_000);
    expect(peekToast()).toBeNull(); // le bandeau disparaît tout seul
    const log = h.rpcs.find((r) => r.fn === "log_client_error");
    expect(log).toBeDefined();
    expect((log!.args as { p_kind: string }).p_kind).toBe("task_done_42501");
    expect((log!.args as { p_detail: string }).p_detail).toContain("permission denied for table task_done");
    expect(pendingCount()).toBe(0); // un refus du serveur n'est pas rejoué en boucle
  });

  it("VRAIE coupure réseau : la case reste cochée, l'action est mise en attente, aucune fausse alerte ; rejouée toute seule au retour du réseau", async () => {
    h.doneBehavior = "network";
    const ok = await updateState((s) => ({ ...s, done: { ...s.done, [KEY]: true } }));
    expect(ok).toBe(true);
    expect(getState()!.done[KEY]).toBe(true);
    expect(pendingCount()).toBe(1); // indicateur « en attente de synchronisation »
    expect(peekToast()).toBeNull();
    expect(h.rpcs.some((r) => r.fn === "log_client_error")).toBe(false); // pas de réseau : rien à écrire dans la base
    // toujours coupé : on réessaie, l'action reste en attente
    await vi.advanceTimersByTimeAsync(9_000);
    expect(pendingCount()).toBe(1);
    // le réseau revient
    h.doneBehavior = "ok";
    await vi.advanceTimersByTimeAsync(9_000);
    expect(pendingCount()).toBe(0);
    expect(h.serverDone).toEqual([{ task_id: "t1", service_date: "2026-11-30" }]);
    expect(getState()!.done[KEY]).toBe(true);
    expect(peekToast()).toBeNull();
  });

  it("pendant la coupure, une 2e action passe derrière la 1re (ordre conservé) et un rafraîchissement n'écrase pas l'écran", async () => {
    h.doneBehavior = "network";
    await updateState((s) => ({ ...s, done: { ...s.done, [KEY]: true } }));
    await updateState((s) => ({ ...s, done: { ...s.done, "t1@2026-11-29": true } }));
    expect(pendingCount()).toBe(2);
    const { refreshStore } = await import("@/lib/store");
    await refreshStore(true);
    expect(getState()!.done[KEY]).toBe(true); // la base ne sait encore rien : l'écran garde les actions locales
    h.doneBehavior = "ok";
    await flushPending();
    expect(pendingCount()).toBe(0);
    expect(h.serverDone.map((d) => d.service_date)).toEqual(["2026-11-30", "2026-11-29"]);
  });
});
