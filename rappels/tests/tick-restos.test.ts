// Planificateur et plusieurs restos : chaque resto à SES heures, chaque personne ne reçoit que ce qui vient de SON resto.
import { describe, expect, it } from "vitest";
import { runTick, type PushPayload, type Target, type TickDb } from "@/server/push-tick";
import { createTickDb } from "@/server/tick-db";

const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, p256dh: "k", auth: "a" });

describe("chargement des données (tick-db)", () => {
  // faux client Supabase : réponses des fonctions SQL push_*
  const data = {
    handover: 1110,
    restaurants: [{ id: "hb", handover: 1110 }, { id: "b", handover: 1080 }],
    subs: [{ user_id: "lea", endpoint: "e1", p256dh: "k", auth_key: "a" }, { user_id: "max", endpoint: "e2", p256dh: "k", auth_key: "a" }],
    settings: [
      { user_id: "lea", restaurant_id: "hb", notify: true, schedule: "SSSSSSS", handover_min: 1110, bilan_lead_min: 15, plan_days: {} },
      { user_id: "max", restaurant_id: "b", notify: true, schedule: "JJJJJJJ", handover_min: 1080, bilan_lead_min: 15, plan_days: {} },
    ],
    tasks: [], done: [], claims: [], outcomes: [], transfers_in: [],
  };
  const mission = (id: string, resto: string) => ({ id, user_id: "boss", title: id, description: null, days: [0, 1, 2, 3, 4, 5, 6], team: "both", mode: "times", times: ["12:00"], every_min: null, start_time: null, end_time: null, paused: false, restaurant_id: resto });
  const sb = { rpc: async (fn: string) => ({ data: fn === "push_tick_data" ? data : fn === "push_missions" ? [mission("m-hb", "hb"), mission("m-b", "b")] : null, error: null }) };

  it("chaque personne : la relève et les missions de SON resto", async () => {
    const db = createTickDb(sb as never, "s");
    const targets = await db.loadTargets(["2026-11-23"]);
    const lea = targets.find((t) => t.userId === "lea")!;
    const max = targets.find((t) => t.userId === "max")!;
    expect([lea.restoId, lea.handover, lea.missions?.map((m) => m.id)]).toEqual(["hb", 1110, ["m-hb"]]);
    expect([max.restoId, max.handover, max.missions?.map((m) => m.id)]).toEqual(["b", 1080, ["m-b"]]);
    expect(await db.restaurants!()).toMatchObject([{ id: "hb", handover: 1110 }, { id: "b", handover: 1080 }]);
  });
});

describe("fin d'équipe : chaque resto à SON heure", () => {
  const target = (userId: string, restoId: string, handover: number): Target => ({ userId, restoId, schedule: "JJJJJJJ", subs: [sub(1)], tasks: [], done: new Set(), claims: new Map(), outcomes: new Map(), handover, bilanLead: 15, transferTasks: [], transferIn: new Set() });
  const make = () => {
    const closed: string[] = [];
    const asked: string[] = [];
    const sent: PushPayload[] = [];
    const db: TickDb = {
      loadTargets: async () => [target("lea", "hb", 1110), target("max", "b", 1080)],
      restaurants: async () => [{ id: "hb", handover: 1110 }, { id: "b", handover: 1080 }],
      claim: async () => true,
      removeSubscription: async () => undefined,
      followups: async () => ({ relances: [], postponed: [] }),
      notices: async () => ({ claims: [], outbox: [] }),
      bilanClaim: async () => true,
      bilanReminders: async () => [],
      closeService: async (d, team, resto) => (closed.push(`${resto}:${team}:${d}`), 1),
      managerSummaries: async (d, team) => {
        asked.push(`${team}:${d}`);
        return [{ restoId: "b", total: 2, lines: [{ prenom: "Max", count: 2 }], managers: [{ userId: "zed", subs: [sub(9)] }] }];
      },
    };
    return { db, closed, asked, sent, send: async (_s: unknown, p: PushPayload) => (sent.push(p), "ok" as const) };
  };

  it("18h05 : seule l'équipe Jour du B (relève 18h00) se clôture ; #hb (18h30) pas encore", async () => {
    const x = make();
    await runTick(new Date("2026-11-23T17:05:00Z"), x.db, x.send as never); // lundi 18h05 à Paris
    expect(x.closed).toEqual(["b:jour:2026-11-23"]);
  });
  it("18h35 : l'équipe Jour de #hb se clôture à son tour", async () => {
    const x = make();
    await runTick(new Date("2026-11-23T17:35:00Z"), x.db, x.send as never);
    expect(x.closed).toEqual(["hb:jour:2026-11-23", "b:jour:2026-11-23"]);
  });
  it("le résumé est demandé une seule fois, et n'arrive qu'aux responsables du resto concerné", async () => {
    const x = make();
    await runTick(new Date("2026-11-23T17:05:00Z"), x.db, x.send as never);
    expect(x.asked).toEqual(["jour:2026-11-23"]);
    expect(x.sent.filter((p) => p.tag.startsWith("resume:"))).toHaveLength(1);
    expect(x.sent.find((p) => p.tag.startsWith("resume:"))!.body).toContain("Max");
  });
  it("ancienne base (aucune liste de restos) : un seul resto, à la relève des personnes, comme avant", async () => {
    const x = make();
    delete (x.db as Partial<TickDb>).restaurants;
    await runTick(new Date("2026-11-23T17:35:00Z"), x.db, x.send as never);
    expect(x.closed).toEqual(["undefined:jour:2026-11-23"]);
  });
});
