import { describe, expect, it } from "vitest";
import { doneKey, markTransferOnly, parseDoneKey, planDaysFromRows, rowToTask, splitTestTasks, taskToFields, type TaskRow } from "@/lib/db-map";
import { sanitizeLocalTask } from "@/lib/local-import";
import { diffState, isEmptyOps } from "@/lib/sync-diff";
import type { AppState, Task } from "@/lib/types";

const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: "Tâche de test", category: "Caisse", time: "19:00", days: [0, 1], team: "both", remind: 5, untilDone: true, paused: false, ...extra });
const state = (extra: Partial<AppState> = {}): AppState => ({
  categories: ["Caisse", "Autre"],
  tasks: [task("a"), task("b")],
  done: {},
  notified: {},
  claims: {},
  testTasks: [],
  outcomes: {},
  transfers: [],
  planDays: {},
  closures: {},
  archivedTasks: [],
  settings: { defaultRemind: 5, notify: true, handover: 1110, schedule: null, bilanLead: 15, managerNotify: true },
  // Seul le RESPONSABLE écrit des tâches : c'est lui qui est testé dans la plupart des cas.
  profile: { id: "u1", email: "s@hb.fr", prenom: "Sam", role: "responsable" },
  ...extra,
});

describe("diffState : ce qui part dans la base", () => {
  it("ne fait rien si rien n'a changé (et ignore les rappels déjà envoyés, propres à l'appareil)", () => {
    const s = state();
    expect(isEmptyOps(diffState(s, { ...s, notified: { "a@2026-11-23": true } }))).toBe(true);
  });

  it("détecte ajout, modification et suppression de tâches", () => {
    const prev = state();
    const next = state({ tasks: [task("a", { title: "Nouveau titre" }), task("c")] });
    const ops = diffState(prev, next);
    expect(ops.taskInserts.map((t) => t.id)).toEqual(["c"]);
    expect(ops.taskUpdates.map((t) => t.id)).toEqual(["a"]);
    expect(ops.taskDeletes).toEqual(["b"]);
  });

  it("détecte les tâches cochées / décochées", () => {
    const prev = state({ done: { "a@2026-11-23": true } });
    const ops = diffState(prev, state({ done: { "b@2026-11-23": true } }));
    expect(ops.doneAdds).toEqual(["b@2026-11-23"]);
    expect(ops.doneRemoves).toEqual(["a@2026-11-23"]);
  });

  it("détecte réglages et prénom", () => {
    const ops = diffState(state(), state({ settings: { defaultRemind: 15, notify: true, handover: 1110, schedule: null, bilanLead: 15, managerNotify: true }, profile: { id: "u1", email: "s@hb.fr", prenom: "Sam B.", role: "responsable" } }));
    expect(ops.settingsChanged && ops.profileChanged).toBe(true);
  });

  it("détecte relève, planning et équipe d'une tâche", () => {
    expect(diffState(state(), state({ settings: { defaultRemind: 5, notify: true, handover: 1080, schedule: null, bilanLead: 15, managerNotify: true } })).handoverChanged).toBe(true); // la relève passe par set_handover (responsable)
    expect(diffState(state(), state({ settings: { defaultRemind: 5, notify: true, handover: 1110, schedule: "JSRJSR-", bilanLead: 15, managerNotify: true } })).settingsChanged).toBe(true);
    expect(diffState(state(), state({ tasks: [task("a", { team: "soir" }), task("b")] })).taskUpdates.map((t) => t.id)).toEqual(["a"]);
    expect(diffState(state(), state({ tasks: [task("a", { paused: true }), task("b")] })).taskUpdates.map((t) => t.id)).toEqual(["a"]);
    expect(diffState(state(), state({ tasks: [task("a", { repeatEvery: 30, endTime: "18:00" }), task("b")] })).taskUpdates.map((t) => t.id)).toEqual(["a"]);
  });
});

describe("correspondance base ↔ app", () => {
  const row: TaskRow = { id: "x", user_id: "u1", assigned_by: "boss", title: "Frigo", category: "Stock", at_time: "00:30", days: [4, 0], once_date: "2026-11-23", team: "soir", remind: 15, repeat_every: 30, end_time: "18:00", until_done: false, paused: true, note: null };

  it("lit une ligne de la base", () => {
    expect(rowToTask(row)).toEqual({ id: "x", title: "Frigo", category: "Stock", time: "00:30", days: [0, 4], date: "2026-11-23", team: "soir", remind: 15, repeatEvery: 30, endTime: "18:00", untilDone: false, paused: true, assigned: true, ownerId: "u1" });
  });

  it("lit le mode (chacun / un seul), le caissier visé et l'archivage", () => {
    expect(rowToTask({ ...row, share_mode: "one" })).toMatchObject({ ownerId: "u1", shareMode: "one" });
    expect(rowToTask({ ...row, target_user: "u9", archived: true })).toMatchObject({ targetUser: "u9", archived: true });
    expect(rowToTask(row).targetUser).toBeUndefined();
    expect(rowToTask(row).archived).toBeUndefined();
  });

  it("écrit le caissier visé et le mode de partage (le responsable seul le peut, la base le vérifie)", () => {
    expect(taskToFields(task("a", { targetUser: "u9", shareMode: "each" }))).toMatchObject({ target_user: "u9", share_mode: "each" });
    expect(taskToFields(task("a", { shareMode: "one" }))).toMatchObject({ target_user: null, share_mode: "one" });
    expect(taskToFields(task("a"))).toMatchObject({ target_user: null, share_mode: "each" });
  });

  it("tâche vue seulement parce qu'on me l'a transmise = transférée ; sinon elle me concerne par mon planning", () => {
    const mgr = (id: string, extra: Partial<Task> = {}) => task(id, { ownerId: "boss", ...extra });
    const planning = { week: "S------", days: {} };
    const [soir, jour, ciblee, autre] = markTransferOnly([mgr("soir", { team: "soir" }), mgr("jour", { team: "jour" }), mgr("ciblee", { team: "jour", targetUser: "me" }), mgr("autre", { team: "soir", targetUser: "x" })], "me", planning);
    expect(soir!.transferOnly).toBeUndefined(); // je travaille le soir
    expect(jour!.transferOnly).toBe(true); // je ne suis jamais de jour
    expect(ciblee!.transferOnly).toBeUndefined(); // elle me vise
    expect(autre!.transferOnly).toBe(true);
    expect(markTransferOnly([mgr("jour", { team: "jour" })], "me", { week: "S------", days: { "2026-11-26": "J" } })[0]!.transferOnly).toBeUndefined(); // une exception « Jour » suffit
    expect(markTransferOnly([mgr("both", { team: "both" })], "me", { week: null, days: {} })[0]!.transferOnly).toBe(true); // planning vide
  });

  it("exceptions de planning : seules les lettres valides sont gardées", () => {
    expect(planDaysFromRows([{ service_date: "2026-11-26", team: "S" }, { service_date: "2026-11-27", team: "X" }])).toEqual({ "2026-11-26": "S" });
  });

  it("sépare tâches de test et tâches archivées des tâches actives", () => {
    const r = splitTestTasks([task("a", { ownerId: "u1" }), task("t", { ownerId: "u1", isTest: true }), task("z", { archived: true, ownerId: "u2" })], "u1");
    expect(r.tasks.map((t) => t.id)).toEqual(["a"]);
    expect(r.testTasks.map((t) => t.id)).toEqual(["t"]);
    expect(r.archivedTasks.map((t) => t.id)).toEqual(["z"]);
  });

  it("écrit la fréquence : l'heure de fin est facultative", () => {
    expect(taskToFields(task("a", { repeatEvery: 30, endTime: "18:00" }))).toMatchObject({ repeat_every: 30, end_time: "18:00", until_done: true, paused: false });
    expect(taskToFields(task("a", { repeatEvery: 30 }))).toMatchObject({ repeat_every: 30, end_time: null }); // sans fin : jusqu'à la fin de l'équipe
    expect(taskToFields(task("a", { endTime: "18:00" }))).toMatchObject({ repeat_every: null, end_time: null }); // une fin sans répétition n'est pas écrite
    expect(taskToFields(task("a"))).toMatchObject({ repeat_every: null, end_time: null });
  });

  it("n'écrit jamais user_id ni assigned_by dans les champs modifiables", () => {
    const fields = taskToFields(rowToTask(row));
    expect(Object.keys(fields)).not.toContain("user_id");
    expect(Object.keys(fields)).not.toContain("assigned_by");
    expect(fields).toMatchObject({ at_time: "00:30", once_date: "2026-11-23", note: null });
  });

  it("clé « fait » aller-retour", () => {
    expect(parseDoneKey(doneKey("abc", "2026-11-23"))).toEqual({ taskId: "abc", serviceDate: "2026-11-23" });
  });
});

describe("import des anciennes tâches du téléphone", () => {
  it("garde une tâche valide avec un nouvel identifiant", () => {
    const t = sanitizeLocalTask({ id: "tache-locale", title: " Ma tâche ", category: "Caisse", time: "19:00", days: [0, 1, 1, 9], remind: 5 });
    expect(t).toMatchObject({ title: "Ma tâche", days: [0, 1], remind: 5, team: "both" });
    expect(t?.id).not.toBe("ex-ouverture");
  });

  it("corrige ce qui est douteux et refuse ce qui est inutilisable", () => {
    expect(sanitizeLocalTask({ title: "X", category: "Piscine", time: "20:00", days: [2], remind: 700 })).toMatchObject({ category: "Autre", remind: 5 });
    expect(sanitizeLocalTask({ title: "X", category: "Caisse", time: "25:00", days: [2] })).toBeNull();
    expect(sanitizeLocalTask({ title: "", category: "Caisse", time: "20:00", days: [2] })).toBeNull();
    expect(sanitizeLocalTask({ title: "X", category: "Caisse", time: "20:00", days: [] })).toBeNull();
    expect(sanitizeLocalTask("n'importe quoi")).toBeNull();
  });
});

describe("seul le responsable écrit des tâches", () => {
  const boss = state().profile;
  const cashier = { ...boss, id: "u2", role: "caissier" as const, prenom: "Léa" };
  const received = task("r", { ownerId: "boss", team: "soir" }); // une tâche reçue par un caissier

  it("un caissier : modifier, supprimer ou créer une tâche n'envoie RIEN dans la base", () => {
    const s = state({ profile: cashier, tasks: [received] });
    expect(isEmptyOps(diffState(s, { ...s, tasks: [{ ...received, title: "piraté", time: "03:00" }] }))).toBe(true);
    expect(isEmptyOps(diffState(s, { ...s, tasks: [] }))).toBe(true);
    expect(isEmptyOps(diffState(s, { ...s, tasks: [received, task("n", { ownerId: "u2" }), task("m")] }))).toBe(true);
  });

  it("un caissier : cocher une tâche reçue s'enregistre (chacun coche de son côté)", () => {
    const s = state({ profile: cashier, tasks: [received] });
    expect(diffState(s, { ...s, done: { "r@2026-11-23": true } }).doneAdds).toEqual(["r@2026-11-23"]);
  });

  it("un caissier : la relève ne part jamais dans la base (réglage du responsable)", () => {
    const s = state({ profile: cashier, tasks: [] });
    expect(diffState(s, { ...s, settings: { ...s.settings, handover: 1080 } }).handoverChanged).toBe(false);
  });

  it("le responsable : ses tâches partent, pas celles d'un autre ; caissier visé et mode comptent", () => {
    const mine = task("a", { ownerId: "u1" });
    const other = task("c", { ownerId: "u2" });
    const s = state({ tasks: [mine, other] });
    const ops = diffState(s, { ...s, tasks: [{ ...mine, title: "Nouveau", targetUser: "u9" }, { ...other, title: "autre" }, task("n")] });
    expect(ops.taskUpdates.map((t) => t.id)).toEqual(["a"]);
    expect(ops.taskInserts.map((t) => t.id)).toEqual(["n"]);
    expect(diffState(s, { ...s, tasks: [{ ...mine, shareMode: "one" }, other] }).taskUpdates.map((t) => t.id)).toEqual(["a"]);
  });
});

describe("mon planning : exceptions de jours précis", () => {
  const cashier = { id: "u2", email: "l@hb.fr", prenom: "Léa", role: "caissier" as const };
  it("ajout, changement et retrait d'une exception partent dans la base", () => {
    const s = state({ profile: cashier, tasks: [], planDays: { "2026-11-26": "S", "2026-11-27": "J" } });
    const ops = diffState(s, { ...s, planDays: { "2026-11-26": "R", "2026-11-28": "S" } });
    expect(ops.planUpserts).toEqual([{ date: "2026-11-26", team: "R" }, { date: "2026-11-28", team: "S" }]);
    expect(ops.planDeletes).toEqual(["2026-11-27"]);
    expect(isEmptyOps(diffState(s, { ...s }))).toBe(true);
  });
  it("la semaine type est un réglage (planning) ; la case « prévenir » aussi", () => {
    const s = state({ profile: cashier, tasks: [] });
    expect(diffState(s, { ...s, settings: { ...s.settings, schedule: "SSSSS--" } }).settingsChanged).toBe(true);
    expect(diffState(s, { ...s, settings: { ...s.settings, managerNotify: false } }).settingsChanged).toBe(true);
  });
});
