// Suppression des tâches d'exemple : la migration SQL est exécutée sur le VRAI schéma (PGlite) avec un mélange de tâches
// d'exemple et de vraies tâches : seules les tâches d'exemple exactes partent, jamais celles de l'utilisateur.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { isLegacySample, purgeLegacySamples, readLocalTasks } from "@/lib/local-import";
import { rowToTask, splitTestTasks, type TaskRow } from "@/lib/db-map";

const ROOT = join(__dirname, "..");
const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

let db: PGlite;
const q = (sql: string, params?: unknown[]) => db.query<Record<string, unknown>>(sql, params);
const ALL = "{0,1,2,3,4,5,6}";
const users = { test: "", naim: "", lea: "" };
const kept = new Set<string>(); // ids qui ne doivent JAMAIS être supprimés
const doomed = new Set<string>(); // tâches d'exemple, à supprimer

async function add(user: string, title: string, category: string, time: string, o: { note?: string | null; days?: string; team?: string; extra?: Record<string, unknown>; test?: boolean; assignedBy?: string | null } = {}) {
  const cols = ["user_id", "title", "category", "at_time", "days", "team", "note", "is_test", "assigned_by", ...Object.keys(o.extra ?? {})];
  const vals = [user, title, category, time, o.days ?? ALL, o.team ?? "both", o.note ?? null, o.test ?? false, o.assignedBy ?? null, ...Object.values(o.extra ?? {})];
  const r = await q(`insert into public.tasks (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, vals);
  return r.rows[0]!.id as string;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(ROOT, "supabase/schema.sql"), "utf8"));
  const mk = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
  users.test = await mk("test@hb.fr", "TEST");
  users.naim = await mk("naim@hb.fr", "Naïm");
  users.lea = await mk("lea@hb.fr", "Léa");
  await q("update public.profiles set role = 'responsable' where id = $1", [users.naim]);

  // --- tâches d'exemple (1re version : importées d'un ancien téléphone, équipe « les deux »)
  const NOTE_FOND = "Compte les billets et les pièces, note le total.";
  const NOTE_FRIGO = "Réassortir canettes et bouteilles, vérifier les dates.";
  const NOTE_CLOT = "Ticket Z, comptage, mise en coffre.";
  for (const [t, c, h, n] of [
    ["Ouvrir la caisse", "Caisse", "19:00", null], ["Vérifier le fond de caisse", "Caisse", "19:05", NOTE_FOND], ["Réappro sauces et gobelets", "Stock", "21:00", null],
    ["Nettoyer le comptoir", "Hygiène", "23:00", null], ["Vérif frigo boissons", "Stock", "00:30", NOTE_FRIGO], ["Clôture caisse", "Caisse", "02:30", NOTE_CLOT],
  ] as const) doomed.add(await add(users.test, t, c, h, { note: n }));
  // --- 2e version (équipes Jour / Soir), chez un autre compte, relève 18h00 ET 18h30
  for (const [t, c, h, team, n] of [
    ["Ouvrir la caisse + fond de caisse", "Caisse", "10:50", "jour", NOTE_FOND], ["Mise en place comptoir", "Salle", "11:00", "jour", null], ["Réappro sauces et gobelets", "Stock", "14:00", "jour", null],
    ["Nettoyage comptoir", "Hygiène", "16:30", "jour", null], ["Transmission à l'équipe du soir", "Caisse", "17:45", "jour", "Passe les consignes et le point caisse."],
    ["Transmission à l'équipe du soir", "Caisse", "18:15", "jour", "Passe les consignes et le point caisse."], ["Vérifier le fond de caisse après relève", "Caisse", "18:05", "soir", null],
    ["Vérifier le fond de caisse après relève", "Caisse", "18:35", "soir", null], ["Réappro sauces et gobelets", "Stock", "20:30", "soir", null], ["Nettoyage comptoir", "Hygiène", "22:30", "soir", null],
    ["Vérif frigo boissons", "Stock", "00:30", "soir", NOTE_FRIGO], ["Clôture caisse", "Caisse", "01:30", "soir", NOTE_CLOT],
  ] as const) doomed.add(await add(users.lea, t, c, h, { team, note: n }));

  // --- VRAIES tâches : à ne jamais toucher
  for (const [u, t, c, h, o] of [
    [users.naim, "Vérification stock cookies", "Stock", "12:00", { days: "{0,2}" }],
    [users.naim, "Ouverture caisse", "Salle", "11:00", { team: "jour", days: "{0,2}", note: "- Chaise \n- préparer plateau à cookie" }],
    [users.naim, "Prise de température", "Autre", "19:15", { team: "soir" }],
    // même titre qu'un exemple, mais MODIFIÉ ou différent : c'est la mienne
    [users.naim, "Ouvrir la caisse", "Caisse", "19:30", {}], // autre heure
    [users.naim, "Ouvrir la caisse", "Caisse", "19:00", { note: "ma note à moi" }], // autre note
    [users.naim, "Ouvrir la caisse", "Salle", "19:00", {}], // autre catégorie
    [users.naim, "Clôture caisse", "Caisse", "01:30", { note: NOTE_CLOT, days: "{0,1,2,3,4}" }], // pas tous les jours
    [users.naim, "Clôture caisse", "Caisse", "01:30", { note: NOTE_CLOT, extra: { once_date: "2026-12-05" } }], // date unique
    [users.naim, "Réappro sauces et gobelets", "Stock", "14:00", { extra: { repeat_every: 30, end_time: "18:00" } }], // avec répétition
    [users.naim, "Nettoyage comptoir", "Hygiène", "16:30", { test: true }], // tâche du mode test
    [users.lea, "Nettoyage comptoir", "Hygiène", "22:30", { assignedBy: users.naim }], // assignée par le responsable
  ] as const) kept.add(await add(u, t, c, h, o as never));
  // exemples exacts MAIS partagé / transmis : on ne les touche pas
  const shared = await add(users.lea, "Mise en place comptoir", "Salle", "11:00", { team: "jour" });
  await q("insert into public.task_shares (task_id, recipient_id) values ($1, $2)", [shared, users.naim]);
  kept.add(shared);
  const moved = await add(users.lea, "Vérif frigo boissons", "Stock", "00:30", { team: "soir", note: NOTE_FRIGO });
  await q("insert into public.task_transfers (group_id, task_id, service_date, target_date, target_team, from_user, to_user, expires_at) values (gen_random_uuid(), $1, '2026-11-26', '2026-11-27', 'jour', $2, $3, now() + interval '1 hour')", [moved, users.lea, users.naim]);
  kept.add(moved);
  // historique rattaché à un exemple : part avec lui
  const first = [...doomed][0]!;
  await q("insert into public.task_done (task_id, service_date, user_id) values ($1, '2026-11-26', $2)", [first, users.test]);
});

const file = (n: string) => readFileSync(join(ROOT, "supabase/migrations", n), "utf8");

describe("migration SQL : supprimer les tâches d'exemple déjà enregistrées", () => {
  it("étape 1 (SELECT) : liste exactement les exemples, sans rien modifier", async () => {
    const before = (await q("select count(*)::int as n from public.tasks")).rows[0]!.n as number;
    const r = await q(file("2026-11-30_exemples-1-verifier.sql"));
    const ids = new Set((r.rows as { id: string }[]).map((x) => x.id));
    expect(ids).toEqual(doomed);
    expect(r.rows).toHaveLength(18);
    expect(Object.keys(r.rows[0]!)).toEqual(["id", "compte", "titre", "categorie", "heure", "equipe", "note", "created_at"]);
    expect((await q("select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(before); // rien n'a été supprimé
  });

  it("étape 2 (DELETE) : supprime EXACTEMENT la liste de l'étape 1 ; aucune tâche de l'utilisateur n'est touchée", async () => {
    const del = await q(file("2026-11-30_exemples-2-supprimer.sql"));
    expect(new Set((del.rows as { id: string }[]).map((x) => x.id))).toEqual(doomed);
    const left = new Set((await q("select id from public.tasks")).rows.map((r) => r.id as string));
    for (const id of kept) expect(left.has(id), `la tâche ${id} devait rester`).toBe(true);
    for (const id of doomed) expect(left.has(id)).toBe(false);
    expect(left.size).toBe(kept.size);
    expect((await q("select count(*)::int as n from public.task_done")).rows[0]!.n).toBe(0); // l'historique de l'exemple est parti avec lui
  });

  it("les titres de l'utilisateur sont intacts (cookies, ouverture caisse détaillée…)", async () => {
    const titles = (await q("select title from public.tasks where user_id = (select id from auth.users where email = 'naim@hb.fr') and not is_test order by title")).rows.map((r) => r.title);
    expect(titles).toEqual(expect.arrayContaining(["Vérification stock cookies", "Ouverture caisse", "Prise de température", "Ouvrir la caisse"]));
  });

  it("relançable sans effet, et la liste de l'étape 1 est maintenant vide", async () => {
    expect((await q(file("2026-11-30_exemples-1-verifier.sql"))).rows).toHaveLength(0);
    expect((await q(file("2026-11-30_exemples-2-supprimer.sql"))).rows).toHaveLength(0);
    expect((await q("select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(kept.size);
  });
});

describe("tâches de test : séparées des vraies", () => {
  const row = (extra: Partial<TaskRow>): TaskRow => ({ id: "x", user_id: "me", assigned_by: null, title: "T", category: "Autre", at_time: "12:00", days: [0], once_date: null, team: "both", remind: 0, repeat_every: null, end_time: null, until_done: true, paused: false, note: null, ...extra });
  it("mes tâches is_test vont dans « Test » seulement ; une tâche de test partagée avec moi reste une invitation", () => {
    const tasks = [rowToTask(row({ id: "a" })), rowToTask(row({ id: "b", is_test: true })), rowToTask(row({ id: "c", is_test: true, user_id: "boss" }))];
    const s = splitTestTasks(tasks, "me");
    expect(s.tasks.map((t) => t.id)).toEqual(["a", "c"]); // « c » vient du responsable, partagée avec le compte de test
    expect(s.testTasks.map((t) => t.id)).toEqual(["b"]);
    expect(s.testTasks[0]!.isTest).toBe(true);
    expect(splitTestTasks(tasks, "boss").testTasks.map((t) => t.id)).toEqual(["c"]);
  });
});

describe("anciennes tâches d'exemple dans le stockage du téléphone", () => {
  const store = new Map<string, string>();
  const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const legacy = (tasks: unknown[]) => store.set("hb-rappels:v1", JSON.stringify({ tasks, done: {} }));
  const mine = { id: "abc-123", title: "Ma tâche à moi", category: "Autre", time: "12:00", days: [0, 1], remind: 5 };

  beforeAll(() => void Object.defineProperty(globalThis, "localStorage", { value: ls, configurable: true }));

  it("reconnaît les tâches d'exemple de la maquette (identifiants « ex-… »)", () => {
    expect(isLegacySample({ id: "ex-cloture" })).toBe(true);
    expect(isLegacySample({ id: "abc-123" })).toBe(false);
    expect(isLegacySample(null)).toBe(false);
  });
  it("ne propose JAMAIS d'importer un exemple, mais garde les tâches de l'utilisateur", () => {
    legacy([{ id: "ex-ouverture", title: "Ouvrir la caisse", category: "Caisse", time: "19:00", days: [0, 1], remind: 5 }, mine, { id: "ex-frigo", title: "Vérif frigo boissons", category: "Stock", time: "00:30", days: [0], remind: 5 }]);
    expect(readLocalTasks().map((t) => t.title)).toEqual(["Ma tâche à moi"]);
    // et les exemples ont été effacés du téléphone
    expect((JSON.parse(store.get("hb-rappels:v1")!) as { tasks: { id: string }[] }).tasks.map((t) => t.id)).toEqual(["abc-123"]);
  });
  it("uniquement des exemples : la clé locale est supprimée, rien à importer", () => {
    legacy([{ id: "ex-fond", title: "Vérifier le fond de caisse", category: "Caisse", time: "19:05", days: [0], remind: 0 }]);
    expect(purgeLegacySamples()).toBe(1);
    expect(store.has("hb-rappels:v1")).toBe(false);
    expect(readLocalTasks()).toEqual([]);
  });
});

describe("plus aucune trace des anciennes tâches d'exemple", () => {
  const TITLES = [
    "Ouvrir la caisse", "Mise en place comptoir", "Réappro sauces", "Nettoyage comptoir", "Nettoyer le comptoir", "Transmission à l'équipe du soir",
    "Vérifier le fond de caisse", "Vérif frigo boissons", "Clôture caisse", "Compte les billets et les pièces, note le total", "Ticket Z, comptage, mise en coffre",
    "Réassortir canettes", "Passe les consignes et le point caisse", "sampleTasks", "samples", "tâches d'exemple", "Ajouter les tâches d",
  ];
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? (["node_modules", ".next"].includes(f) ? [] : walk(p)) : [p];
    });
  // les migrations de nettoyage (et leur doc) CITENT ces titres pour pouvoir les supprimer de la base : c'est voulu
  const ALLOWED = [/supabase[\\/]migrations[\\/]2026-11-30_exemples/, /docs[\\/]EXEMPLES\.md$/, /tests[\\/]examples-cleanup\.test\.ts$/];

  it("ni dans le code, ni dans les textes, ni dans la doc, ni dans le schéma", () => {
    const files = [...walk(join(ROOT, "src")), ...walk(join(ROOT, "public")), ...walk(join(ROOT, "docs")), ...walk(join(ROOT, "supabase")), ...walk(join(ROOT, "tests")), join(ROOT, "README.md")].filter((f) => /\.(tsx?|css|md|sql|js|json|mjs)$/.test(f));
    const hits: string[] = [];
    for (const f of files) {
      if (ALLOWED.some((a) => a.test(f))) continue;
      const text = readFileSync(f, "utf8");
      for (const t of TITLES) if (text.includes(t)) hits.push(`${f.replace(ROOT, "")} → « ${t} »`);
    }
    expect(hits).toEqual([]);
  });
  it("le fichier des tâches d'exemple n'existe plus", () => {
    expect(() => statSync(join(ROOT, "src/lib/samples.ts"))).toThrow();
  });
});
