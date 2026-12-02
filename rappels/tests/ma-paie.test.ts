// « Ma paie » : strictement PERSONNELLE. Teste le VRAI schéma SQL : le responsable ne lit ni ne modifie la paie d'un caissier,
// un caissier ne lit ni celle du responsable ni celle d'un autre caissier ; le mode test et le journal d'anomalies n'y touchent pas.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text); insert into vault.decrypted_secrets values ('hb_cron_secret', 's');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
let db: PGlite;
const ids = { boss: "", lea: "", tom: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;

const addShift = (uid: string, extra: { start?: string; end?: string; breakMin?: number } = {}) =>
  as(uid, () => q("insert into public.pay_shifts (user_id, work_date, start_at, end_at, break_min, deliveries, rate_cents, bonus_cents) values ($1, '2026-11-23', $2, $3, $4, 12, 1200, 100) returning id", [uid, extra.start ?? "2026-11-23T10:00:00Z", extra.end ?? "2026-11-23T17:30:00Z", extra.breakMin ?? 0]));
const addAdvance = (uid: string, cents = 2000) => as(uid, () => q("insert into public.pay_advances (user_id, advance_date, amount_cents) values ($1, '2026-11-24', $2) returning id", [uid, cents]));
const save = (uid: string, h: number, d: number) => as(uid, () => q("select public.pay_save_settings($1, $2)", [h, d]));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.boss = await user("sam@hb.fr", "Sam");
  ids.lea = await user("lea@hb.fr", "Léa");
  ids.tom = await user("tom@hb.fr", "Tom");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.boss]);
  for (const [uid, rate] of [[ids.boss, 1500], [ids.lea, 1200], [ids.tom, 1100]] as const) {
    await save(uid, rate, 100);
    await addShift(uid);
    await addAdvance(uid);
  }
});

describe("chacun a sa paie, et la sienne seulement", () => {
  const tables = ["pay_settings", "pay_shifts", "pay_advances"];

  it("chacun lit uniquement SES lignes (réglages, saisies, avances)", async () => {
    for (const [uid, rate] of [[ids.boss, 1500], [ids.lea, 1200], [ids.tom, 1100]] as const) {
      for (const t of tables) {
        const rows = (await as(uid, () => q(`select user_id from public.${t}`))).rows;
        expect(rows, `${t} pour ${uid}`).toHaveLength(1);
        expect(rows[0]!.user_id).toBe(uid);
      }
      expect((await as(uid, () => q("select hourly_cents from public.pay_settings"))).rows[0]!.hourly_cents).toBe(rate);
    }
  });

  it("le RESPONSABLE ne peut PAS lire la paie d'un caissier (ni ses saisies, ni ses avances, ni son taux)", async () => {
    for (const t of tables) {
      expect((await as(ids.boss, () => q(`select * from public.${t} where user_id = $1`, [ids.lea]))).rows).toHaveLength(0);
      expect((await as(ids.boss, () => q(`select * from public.${t} where user_id <> $1`, [ids.boss]))).rows).toHaveLength(0);
    }
  });

  it("un caissier ne lit NI celle du responsable NI celle d'un autre caissier", async () => {
    for (const t of tables) {
      expect((await as(ids.lea, () => q(`select * from public.${t} where user_id = any($1::uuid[])`, [[ids.boss, ids.tom]]))).rows).toHaveLength(0);
      expect((await as(ids.tom, () => q(`select * from public.${t} where user_id = any($1::uuid[])`, [[ids.boss, ids.lea]]))).rows).toHaveLength(0);
    }
  });

  it("personne ne modifie ni ne supprime la paie d'un autre (responsable compris)", async () => {
    const leaShift = (await q("select id from public.pay_shifts where user_id = $1", [ids.lea])).rows[0]!.id as string;
    const leaAdv = (await q("select id from public.pay_advances where user_id = $1", [ids.lea])).rows[0]!.id as string;
    for (const who of [ids.boss, ids.tom]) {
      expect((await as(who, () => q("update public.pay_shifts set deliveries = 999 where id = $1 returning id", [leaShift]))).rows).toHaveLength(0);
      expect((await as(who, () => q("delete from public.pay_shifts where id = $1 returning id", [leaShift]))).rows).toHaveLength(0);
      expect((await as(who, () => q("update public.pay_advances set amount_cents = 1 where id = $1 returning id", [leaAdv]))).rows).toHaveLength(0);
      expect((await as(who, () => q("delete from public.pay_advances where id = $1 returning id", [leaAdv]))).rows).toHaveLength(0);
    }
    expect((await q("select deliveries from public.pay_shifts where id = $1", [leaShift])).rows[0]!.deliveries).toBe(12);
    expect((await q("select amount_cents from public.pay_advances where id = $1", [leaAdv])).rows[0]!.amount_cents).toBe(2000);
  });

  it("personne n'écrit au nom d'un autre : insertion avec le user_id d'un autre refusée, changement de propriétaire impossible", async () => {
    expect(await fails(() => addShift(ids.boss).then(() => as(ids.boss, () => q("insert into public.pay_shifts (user_id, work_date, start_at, end_at, rate_cents, bonus_cents) values ($1, '2026-11-25', now(), now() + interval '1 hour', 1, 1)", [ids.lea]))))).not.toBeNull();
    expect(await fails(() => as(ids.boss, () => q("insert into public.pay_advances (user_id, advance_date, amount_cents) values ($1, '2026-11-25', 100)", [ids.lea])))).not.toBeNull();
    const mine = (await q("select id from public.pay_shifts where user_id = $1 limit 1", [ids.tom])).rows[0]!.id as string;
    expect(await fails(() => as(ids.tom, () => q("update public.pay_shifts set user_id = $1 where id = $2", [ids.lea, mine])))).not.toBeNull(); // pas de droit sur user_id
    expect(await fails(() => as(ids.tom, () => q("select public.pay_save_settings(1200, 100)").then(() => q("update public.pay_settings set user_id = $1", [ids.lea]))))).not.toBeNull();
  });

  it("un visiteur non connecté n'a aucun accès", async () => {
    for (const t of tables) expect(await fails(() => as(null, () => q(`select * from public.${t}`)))).not.toBeNull();
    expect(await fails(() => as(null, () => q("select public.pay_save_settings(1, 1)")))).not.toBeNull();
  });

  it("aucune policy de paie ne parle du responsable (pas d'exception, par construction)", async () => {
    const pol = (await q("select policyname, qual, with_check from pg_policies where tablename in ('pay_settings', 'pay_shifts', 'pay_advances')")).rows;
    expect(pol).toHaveLength(3);
    for (const p of pol) {
      expect(String(p.qual) + String(p.with_check)).not.toMatch(/is_manager|responsable/i);
      expect(String(p.qual)).toContain("user_id = auth.uid()");
    }
  });

  it("les fonctions du suivi, du planning d'équipe, du mode test et des anomalies ne lisent jamais la paie", async () => {
    const src = (await q("select string_agg(pg_get_functiondef(p.oid), ' ') as s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname not in ('pay_save_settings')")).rows[0]!.s as string;
    expect(src).not.toMatch(/pay_(settings|shifts|advances)/);
  });
});

describe("règles de la base (sécurité en plus de l'écran)", () => {
  it("jamais plus de 16 h d'un coup, fin après début, pause plus courte que la journée", async () => {
    expect(await fails(() => addShift(ids.lea, { start: "2026-11-24T08:00:00Z", end: "2026-11-25T00:30:00Z" }))).not.toBeNull(); // 16 h 30
    expect(await fails(() => addShift(ids.lea, { start: "2026-11-24T08:00:00Z", end: "2026-11-24T08:00:00Z" }))).not.toBeNull();
    expect(await fails(() => addShift(ids.lea, { start: "2026-11-24T10:00:00Z", end: "2026-11-24T09:00:00Z" }))).not.toBeNull();
    expect(await fails(() => addShift(ids.lea, { start: "2026-11-24T10:00:00Z", end: "2026-11-24T12:00:00Z", breakMin: 120 }))).not.toBeNull();
    await addShift(ids.lea, { start: "2026-11-26T08:00:00Z", end: "2026-11-27T00:00:00Z" }); // 16 h pile : accepté
  });
  it("montants bornés et avance positive", async () => {
    expect(await fails(() => save(ids.lea, -1, 100))).not.toBeNull();
    expect(await fails(() => save(ids.lea, 100001, 100))).not.toBeNull();
    expect(await fails(() => addAdvance(ids.lea, 0))).not.toBeNull();
    expect(await fails(() => addAdvance(ids.lea, -500))).not.toBeNull();
  });
  it("changer son taux ne touche pas aux saisies déjà enregistrées (le taux appliqué est sur chaque saisie)", async () => {
    await save(ids.lea, 1900, 250);
    const rows = (await as(ids.lea, () => q("select rate_cents, bonus_cents from public.pay_shifts where start_at = '2026-11-23T10:00:00Z'"))).rows;
    expect(rows).toEqual([{ rate_cents: 1200, bonus_cents: 100 }]);
    expect((await as(ids.lea, () => q("select hourly_cents, delivery_cents from public.pay_settings"))).rows[0]).toEqual({ hourly_cents: 1900, delivery_cents: 250 });
  });
  it("la migration se rejoue sans erreur", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-06_ma-paie.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    expect((await as(ids.tom, () => q("select count(*)::int as n from public.pay_shifts"))).rows[0]!.n).toBe(1);
  });
  it("le nettoyage du mode test ne touche jamais la paie", async () => {
    const before = (await q("select count(*)::int as n from public.pay_shifts")).rows[0]!.n;
    await as(ids.boss, () => q("select public.test_cleanup()"));
    expect((await q("select count(*)::int as n from public.pay_shifts")).rows[0]!.n).toBe(before);
  });
});
