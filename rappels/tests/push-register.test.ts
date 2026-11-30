// BUG « Impossible d'enregistrer cet appareil » (notifications) : reproduit sur le VRAI schéma SQL avec les droits de la prod.
// Cause : upsert (ON CONFLICT DO UPDATE) qui modifie user_id et endpoint, sans droit UPDATE sur ces colonnes ⇒ 42501.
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
const ids = { a: "", b: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const EP = "https://web.push.apple.com/abc123";
const upsertOld = (uid: string, ep = EP) => as(uid, () => q("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key) values ($1, $2, 'k', 'a') on conflict (endpoint) do update set user_id = excluded.user_id, endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth_key = excluded.auth_key", [uid, ep]));
const register = (uid: string, ep = EP, k = "k1", a = "a1") => as(uid, () => q("select public.push_register($1, $2, $3)", [ep, k, a]));
const rows = async () => (await q("select user_id, p256dh, auth_key from public.push_subscriptions where endpoint = $1", [EP])).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.a = (await q("insert into auth.users (email, raw_user_meta_data) values ('a@hb.fr', '{\"prenom\":\"A\"}') returning id")).rows[0]!.id as string;
  ids.b = (await q("insert into auth.users (email, raw_user_meta_data) values ('b@hb.fr', '{\"prenom\":\"B\"}') returning id")).rows[0]!.id as string;
});

describe("activer les notifications : enregistrer l'appareil", () => {
  it("reproduction : l'ancien upsert est refusé sans droit sur user_id / endpoint (état de la prod)", async () => {
    await q("revoke update on public.push_subscriptions from authenticated");
    await q("grant update (p256dh, auth_key) on public.push_subscriptions to authenticated"); // seuls droits qu'avait la prod
    const e = await fails(() => upsertOld(ids.a));
    expect(e).toMatchObject({ code: "42501", message: expect.stringContaining("permission denied for table push_subscriptions") });
  });

  it("le NOUVEAU client (fonction push_register) enregistre l'appareil, même avec ces droits limités", async () => {
    await register(ids.a);
    expect(await rows()).toEqual([{ user_id: ids.a, p256dh: "k1", auth_key: "a1" }]);
  });

  it("ré-enregistrer le même appareil met à jour les clés sans doublon", async () => {
    await register(ids.a, EP, "k2", "a2");
    expect(await rows()).toEqual([{ user_id: ids.a, p256dh: "k2", auth_key: "a2" }]);
  });

  it("téléphone prêté : l'appareil passe à la personne connectée maintenant, l'ancienne n'y a plus accès", async () => {
    await register(ids.b);
    expect((await rows())[0]!.user_id).toBe(ids.b);
    expect((await as(ids.a, () => q("select * from public.push_subscriptions"))).rows).toHaveLength(0);
  });

  it("entrées invalides refusées (http, vide, trop long) ; anonyme refusé", async () => {
    for (const [ep, k, a] of [["http://x", "k", "a"], [EP, "", "a"], [EP, "k", ""], ["https://" + "x".repeat(2100), "k", "a"]] as const) expect(await fails(() => register(ids.a, ep, k, a))).not.toBeNull();
    await db.exec("select set_config('request.jwt.claim.sub', '', false); set role anon;");
    const e = await fails(() => q("select public.push_register($1, 'k', 'a')", [EP]));
    await db.exec("reset role;");
    expect(e).not.toBeNull();
  });

  it("la migration se rejoue sans erreur et répare aussi l'ancien client (droit sur user_id / endpoint, limité à MES lignes)", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-04_fix-notifications.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await q("delete from public.push_subscriptions");
    await upsertOld(ids.a, "https://web.push.apple.com/ancien-client"); // l'ancien client passe maintenant
    expect((await q("select count(*)::int as n from public.push_subscriptions where user_id = $1", [ids.a])).rows[0]!.n).toBe(1);
    // …mais il ne peut pas voler l'abonnement d'un autre : la policy push_own filtre toujours sur MES lignes
    const e = await fails(() => upsertOld(ids.b, "https://web.push.apple.com/ancien-client"));
    expect(e).not.toBeNull();
    expect((await q("select user_id from public.push_subscriptions where endpoint = 'https://web.push.apple.com/ancien-client'")).rows[0]!.user_id).toBe(ids.a);
  });
});
