// BUG « Pas enregistré » en cochant une tâche : reproduit sur le VRAI schéma SQL (PGlite) avec les droits de la prod.
// Cause : l'app cochait par UPSERT (INSERT … ON CONFLICT DO UPDATE) alors que « authenticated » n'avait pas le droit UPDATE
// sur task_done ⇒ 42501 « permission denied for table task_done » (HTTP 403). Correctif : écriture « ON CONFLICT DO NOTHING »
// côté app + droit UPDATE (colonnes de la clé) côté base.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseDoneKey } from "@/lib/db-map";
import type { SyncOps } from "@/lib/sync-diff";
import { SyncError } from "@/lib/sync-errors";
import { pushOps, type PushCtx } from "@/lib/sync-push";
import { isLockedForTick } from "@/lib/task-guard";

const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  insert into vault.decrypted_secrets values ('hb_cron_secret', 'secret-de-test');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
let db: PGlite;
const ids = { boss: "", lea: "" };
let today = "";
const q = (sql: string, params?: unknown[]) => db.query<Record<string, unknown>>(sql, params);
const newUser = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;

async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role;");
  }
}

type Res = { error: { message: string; code?: string } | null; status: number };
/** Un faux client Supabase branché sur PGlite, connecté comme `uid` : même contrat que le vrai (`{ error, status }`). */
function fakeSb(uid: string, mode: "ignore" | "merge" = "ignore") {
  const exec = async (sql: string, params: unknown[]): Promise<Res> => {
    try {
      await as(uid, () => db.query(sql, params));
      return { error: null, status: 201 };
    } catch (e) {
      const code = (e as { code?: string }).code;
      return { error: { message: (e as Error).message, code }, status: code === "42501" ? 403 : 400 };
    }
  };
  return {
    from: (table: string) => ({
      upsert: (rows: Record<string, unknown>[], opts: { onConflict: string; ignoreDuplicates?: boolean }) => {
        const cols = Object.keys(rows[0]!);
        const ignore = mode === "ignore" ? opts.ignoreDuplicates === true : false; // « merge » = l'ANCIEN comportement du client
        const values = rows.map((_, i) => `(${cols.map((_c, j) => `$${i * cols.length + j + 1}`).join(", ")})`).join(", ");
        const sql = `insert into public.${table} (${cols.join(", ")}) values ${values} on conflict (${opts.onConflict}) ${ignore ? "do nothing" : `do update set ${cols.map((c) => `${c} = excluded.${c}`).join(", ")}`}`;
        return exec(sql, rows.flatMap((r) => cols.map((c) => r[c])));
      },
      delete: () => {
        const where: [string, unknown][] = [];
        const chain = {
          eq: (c: string, v: unknown) => (where.push([c, v]), chain),
          then: (ok: (r: Res) => unknown, ko?: (e: unknown) => unknown) => exec(`delete from public.${table} where ${where.map(([c], i) => `${c} = $${i + 1}`).join(" and ")}`, where.map(([, v]) => v)).then(ok, ko),
        };
        return chain;
      },
    }),
    rpc: async () => ({ error: null, status: 200 }),
  };
}
const ops = (doneAdds: string[] = [], doneRemoves: string[] = []): SyncOps => ({ taskInserts: [], taskUpdates: [], taskDeletes: [], doneAdds, doneRemoves, settingsChanged: false, handoverChanged: false, planUpserts: [], planDeletes: [], profileChanged: false });
const ctx = (uid: string): PushCtx => ({ uid, prenom: "x", settings: { defaultRemind: 5, notify: true, handover: 1110, schedule: null, bilanLead: 15, managerNotify: true } });
const key = (task: string) => `${task}@${today}`;
const tick = (uid: string, task: string, mode: "ignore" | "merge" = "ignore") => pushOps(fakeSb(uid, mode) as never, ops([key(task)]), ctx(uid), () => true);
const untick = (uid: string, task: string) => pushOps(fakeSb(uid) as never, ops([], [key(task)]), ctx(uid), () => true);
const status = async (uid: string, task: string) => ((await as(uid, () => q("select public.my_status($1, $2::date) as r", [task, today]))).rows[0]!.r as { status: string }).status;
const mkTask = async (title: string, extra: { mode?: string } = {}) =>
  (await q("insert into public.tasks (user_id, title, category, at_time, days, team, share_mode) values ($1, $2, 'Autre', '15:00', '{0,1,2,3,4,5,6}', 'soir', $3) returning id", [ids.boss, title, extra.mode ?? "each"])).rows[0]!.id as string;
const occ = (uid: string, task: string, action: string) => as(uid, () => q("select public.occ_act($1, $2::date, $3) as r", [task, today, action]));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.boss = await newUser("sam@hb.fr", "Sam");
  ids.lea = await newUser("lea@hb.fr", "Léa");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.boss]);
  await q("update public.settings set schedule = 'SSSSSSS' where user_id = $1", [ids.lea]);
  today = (await q("select public.current_service_date()::text as d")).rows[0]!.d as string;
});

describe("reproduction : la base de PROD n'a pas le droit UPDATE sur task_done", () => {
  it("l'ancien client (upsert « DO UPDATE ») est refusé : 42501 permission denied for table task_done", async () => {
    await q("revoke update on public.task_done from authenticated"); // état réel de la prod (vérifié par un test SQL en prod)
    const t = await mkTask("Prise de température");
    const err = await tick(ids.boss, t, "merge").then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect((err as SyncError).tech).toMatchObject({ op: "cocher une tâche", table: "task_done", code: "42501", status: 403, message: expect.stringContaining("permission denied for table task_done") });
    expect(await status(ids.boss, t)).toBe("todo"); // rien d'enregistré : c'est ce qu'on voyait à l'écran
  });

  it("le NOUVEAU client coche quand même (INSERT … ON CONFLICT DO NOTHING), même sans le droit UPDATE", async () => {
    const t = await mkTask("Vérification stock cookies");
    await tick(ids.boss, t);
    expect(await status(ids.boss, t)).toBe("done");
    await tick(ids.boss, t); // cocher deux fois : aucune erreur, aucun doublon
    expect((await q("select count(*)::int as n from public.task_done where task_id = $1", [t])).rows[0]!.n).toBe(1);
  });

  it("la migration (grant update sur la clé) répare aussi l'ancien client déjà installé sur les téléphones", async () => {
    await q("grant update (task_id, service_date, user_id) on public.task_done to authenticated"); // 2026-12-02_fix-cocher-tache.sql
    const t = await mkTask("Ancien client");
    await tick(ids.boss, t, "merge");
    expect(await status(ids.boss, t)).toBe("done");
  });

  it("le schéma complet contient bien ce droit (schema.sql à jour)", async () => {
    const r = await q("select count(*)::int as n from information_schema.column_privileges where table_name = 'task_done' and grantee = 'authenticated' and privilege_type = 'UPDATE'");
    expect(r.rows[0]!.n).toBe(3);
  });
});

describe("cocher / décocher : statut « faite » pour le responsable et pour un caissier", () => {
  it("responsable, tâche normale : faite, puis décochée", async () => {
    const t = await mkTask("Normale (responsable)");
    await tick(ids.boss, t);
    expect(await status(ids.boss, t)).toBe("done");
    await untick(ids.boss, t);
    expect(await status(ids.boss, t)).toBe("todo");
  });

  it("caissier, tâche reçue d'après son planning : faite (via l'action du détail puis la case), historique « done »", async () => {
    const t = await mkTask("Normale (caissier)");
    expect((await occ(ids.lea, t, "done")).rows[0]!.r).toMatchObject({ ok: true }); // setTaskDone passe d'abord par occ_act
    await tick(ids.lea, t); // …puis la case s'enregistre (idempotent, même ligne)
    expect(await status(ids.lea, t)).toBe("done");
    expect((await q("select count(*)::int as n from public.task_done where task_id = $1 and user_id = $2", [t, ids.lea])).rows[0]!.n).toBe(1);
    expect((await q("select count(*)::int as n from public.task_events where task_id = $1 and action = 'done'", [t])).rows[0]!.n).toBeGreaterThan(0);
    await untick(ids.lea, t);
    expect(await status(ids.lea, t)).toBe("todo");
  });

  it("tâche « Partagée » (un seul s'en occupe) : le caissier la coche, le responsable (créateur) la coche aussi", async () => {
    const t = await mkTask("Partagée un seul", { mode: "one" });
    expect((await occ(ids.lea, t, "done")).rows[0]!.r).toMatchObject({ ok: true });
    await tick(ids.lea, t);
    expect(await status(ids.lea, t)).toBe("done");
    const t2 = await mkTask("Partagée chacun", { mode: "each" });
    await as(ids.boss, () => q("select public.share_task($1, array[$2]::uuid[], 'each')", [t2, ids.lea]));
    await tick(ids.boss, t2);
    expect(await status(ids.boss, t2)).toBe("done");
    expect((await occ(ids.lea, t2, "done")).rows[0]!.r).toMatchObject({ ok: true });
    await tick(ids.lea, t2);
    expect(await status(ids.lea, t2)).toBe("done");
  });

  it("tâche « Abandonnée » : case verrouillée dans la liste ; on la reprend explicitement, puis elle se coche", async () => {
    const t = await mkTask("À abandonner");
    await occ(ids.lea, t, "abandon");
    expect(await status(ids.lea, t)).toBe("abandoned");
    expect(isLockedForTick(undefined, { status: "abandoned" })).toBe(true); // la case est désactivée (TaskRow + page)
    expect(isLockedForTick("Tom", undefined)).toBe(true); // prise par un collègue
    expect(isLockedForTick(undefined, undefined)).toBe(false);
    await occ(ids.lea, t, "reopen"); // « Reprendre la tâche »
    expect(await status(ids.lea, t)).toBe("todo");
    await tick(ids.lea, t);
    expect(await status(ids.lea, t)).toBe("done");
  });

  it("tâche en retard (journée de la veille, 01h30) : la clé garde la journée de service, la case s'enregistre", async () => {
    const t = await mkTask("En retard");
    const yesterday = (await q("select (public.current_service_date() - 1)::text as d")).rows[0]!.d as string;
    await pushOps(fakeSb(ids.boss) as never, ops([`${t}@${yesterday}`]), ctx(ids.boss), () => true);
    expect((await q("select service_date::text as d from public.task_done where task_id = $1", [t])).rows[0]!.d).toBe(yesterday);
    expect(parseDoneKey(`${t}@${yesterday}`).serviceDate).toBe(yesterday);
  });

  it("un caissier ne peut PAS cocher la tâche d'une autre équipe ou un jour de repos (sécurité conservée)", async () => {
    const t = await mkTask("Équipe soir");
    await q("update public.settings set schedule = 'RRRRRRR' where user_id = $1", [ids.lea]);
    await q("delete from public.planning_days where user_id = $1", [ids.lea]);
    const err = await tick(ids.lea, t).then(() => null, (e: unknown) => e);
    expect((err as SyncError).tech).toMatchObject({ code: "42501", status: 403 });
    await q("update public.settings set schedule = 'SSSSSSS' where user_id = $1", [ids.lea]);
  });
});

describe("migration 2026-12-02_fix-cocher-tache.sql", () => {
  it("se rejoue sans erreur (idempotente) et le journal d'erreurs de l'app fonctionne pour un caissier comme pour le responsable", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-02_fix-cocher-tache.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await as(ids.lea, () => q("select public.log_client_error('task_done_42501', 'cocher une tâche · code 42501 · permission denied for table task_done')"));
    await as(ids.boss, () => q("select public.log_client_error('Mauvais type !!', $1)", ["x".repeat(900)]));
    const rows = (await q("select kind, is_test, length(detail) as n from public.anomalies where kind like 'app_%' order by id")).rows;
    expect(rows).toEqual([{ kind: "app_task_done_42501", is_test: false, n: expect.any(Number) }, { kind: "app_Mauvaistype", is_test: false, n: 300 }]);
  });
});
