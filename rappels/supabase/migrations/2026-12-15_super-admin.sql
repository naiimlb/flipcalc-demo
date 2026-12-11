-- =============================================================================
--  SUPER ADMIN (étape 11) : le « cerveau » de la plateforme, distinct de tout resto.
--
--  - Un compte TECHNIQUE (adresse interne, aucun mail), membre d'aucun resto, créé une seule fois par super_compte_initialiser().
--  - Entrée par un CODE d'accès : vérifié ici seulement (haché bcrypt), jamais écrit dans le code source, posé une seule fois
--    par super_code_initialiser(...), puis modifiable depuis le tableau de bord.
--  - La route serveur de l'app appelle super_entree() avec un secret serveur (coffre Supabase « super_gate_secret ») :
--    5 essais ratés depuis un appareil => blocage ; trop d'essais ratés au total => porte fermée pour tous. Tout est journalisé.
--  - Code bon : le mot de passe du compte technique est remplacé par une valeur aléatoire à usage unique, renvoyée au serveur
--    seul, qui ouvre la session. Personne ne connaît ce mot de passe.
--  - Les pouvoirs ne valent que pour une session ENREGISTRÉE et non expirée (super_sessions) : cookies gardés après la sortie
--    ou l'expiration = plus aucun pouvoir.
--  - Journal en ajout seul : personne ne peut le modifier ni l'effacer.
-- =============================================================================

-- ------------------------------------------------------------------------------ tables ---
create table if not exists public.super_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.super_config (
  id                 boolean primary key default true check (id),
  code_hash          text,
  code_longueur      integer,
  code_change_le     timestamptz,
  essais_max         integer not null default 5  check (essais_max between 3 and 20),
  blocage_min        integer not null default 15 check (blocage_min between 1 and 1440),
  global_max         integer not null default 10 check (global_max between 5 and 200),
  global_fenetre_min integer not null default 60 check (global_fenetre_min between 10 and 1440),
  session_heures     integer not null default 8  check (session_heures between 1 and 24)
);
insert into public.super_config (id) values (true) on conflict do nothing;

-- Essais d'entrée : l'adresse n'est jamais gardée en clair, seulement son empreinte (calculée par le serveur avec le secret).
create table if not exists public.super_essais (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  empreinte text not null,
  resultat  text not null check (resultat in ('ok', 'rate', 'bloque'))
);
create index if not exists super_essais_at_idx on public.super_essais (at desc);
create index if not exists super_essais_emp_idx on public.super_essais (empreinte, at desc);

-- Ticket à usage unique (2 min) qui relie l'entrée par code à la session ouverte juste après.
create table if not exists public.super_tickets (
  hash      text primary key,
  user_id   uuid not null references auth.users (id) on delete cascade,
  expire_le timestamptz not null,
  utilise   boolean not null default false
);

create table if not exists public.super_sessions (
  session_id         uuid primary key,
  user_id            uuid not null references auth.users (id) on delete cascade,
  ouverte_le         timestamptz not null default now(),
  expire_le          timestamptz not null,
  fermee_le          timestamptz,
  essais_rates_avant integer not null default 0
);

create table if not exists public.super_journal (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  acteur        uuid,
  action        text not null,
  restaurant_id uuid,
  details       jsonb not null default '{}'::jsonb
);
create index if not exists super_journal_at_idx on public.super_journal (at desc);

create or replace function public.super_journal_immuable() returns trigger
language plpgsql as $$
begin
  raise exception 'le journal ne se modifie pas' using errcode = '42501';
end;
$$;
drop trigger if exists super_journal_fige on public.super_journal;
create trigger super_journal_fige before update or delete on public.super_journal
  for each row execute function public.super_journal_immuable();
drop trigger if exists super_journal_fige_tout on public.super_journal;
create trigger super_journal_fige_tout before truncate on public.super_journal
  for each statement execute function public.super_journal_immuable();

alter table public.super_admins   enable row level security;
alter table public.super_config   enable row level security;
alter table public.super_essais   enable row level security;
alter table public.super_tickets  enable row level security;
alter table public.super_sessions enable row level security;
alter table public.super_journal  enable row level security;
revoke all on public.super_admins, public.super_config, public.super_essais, public.super_tickets, public.super_sessions, public.super_journal
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------- garde-fous ---
-- Un super admin n'est membre d'aucun resto (et un membre de resto ne peut pas devenir super admin).
create or replace function public.super_pas_membre() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.super_admins where user_id = new.user_id) then
    raise exception 'un super admin n''est membre d''aucun resto' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists membres_pas_super on public.membres;
create trigger membres_pas_super before insert or update of user_id on public.membres
  for each row execute function public.super_pas_membre();

create or replace function public.super_sans_resto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.membres where user_id = new.user_id) then
    raise exception 'ce compte est membre d''un resto' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists super_admins_sans_resto on public.super_admins;
create trigger super_admins_sans_resto before insert on public.super_admins
  for each row execute function public.super_sans_resto();

-- ------------------------------------------------------------------------------ outils ---
create or replace function public.super_log(p_action text, p_resto uuid default null, p_details jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.super_journal (acteur, action, restaurant_id, details) values (auth.uid(), p_action, p_resto, coalesce(p_details, '{}'::jsonb));
$$;

-- Identifiant de la session courante (fourni par Supabase dans le jeton), ou null.
create or replace function public.jwt_session_id() returns uuid
language sql stable set search_path = '' as $$
  select case when s ~ '^[0-9a-fA-F-]{36}$' then s::uuid end
    from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id' as s) x;
$$;

-- Le seul test de pouvoir : CE compte, avec une session enregistrée, ni fermée ni expirée.
create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.super_admins a join public.super_sessions s on s.user_id = a.user_id
     where a.user_id = auth.uid() and s.session_id = public.jwt_session_id() and s.fermee_le is null and s.expire_le > now()
  );
$$;

-- Ce compte est-il le compte technique du super admin (avec ou sans session valide) ? Sert à l'app : session expirée =>
-- retour à la connexion, jamais l'écran « tu n'es rattaché à aucun restaurant ».
create or replace function public.is_super_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.super_admins where user_id = auth.uid());
$$;

-- Les fonctions et écrans « plateforme » existants passent au super admin. L'ancienne table admins_plateforme reste lue
-- jusqu'à ce que l'entrée super admin soit testée en vrai ; elle sera alors vidée (voir docs/SUPER-ADMIN.md).
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_super_admin() or exists (select 1 from public.admins_plateforme where user_id = auth.uid());
$$;

-- --------------------------------------------------------------------------- l'entrée ---
create or replace function public.super_entree(p_secret text, p_code text, p_empreinte text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.super_config;
  v_uid uuid := (select user_id from public.super_admins order by created_at limit 1);
  v_n integer; v_jusqu timestamptz; v_pw text; v_ticket text; v_email text;
begin
  if p_secret is null or p_secret = '' or not exists (
    select 1 from vault.decrypted_secrets where name = 'super_gate_secret' and decrypted_secret = p_secret
  ) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{16,128}$' then raise exception 'empreinte invalide' using errcode = '22023'; end if;

  select * into c from public.super_config where id for update; -- un essai à la fois
  if c.code_hash is null or v_uid is null then return jsonb_build_object('ok', false, 'raison', 'indisponible'); end if;
  delete from public.super_essais where at < now() - interval '30 days';

  -- porte fermée pour tous : trop d'essais ratés dans la fenêtre
  select at + make_interval(mins => c.global_fenetre_min) into v_jusqu from public.super_essais
   where resultat = 'rate' and at > now() - make_interval(mins => c.global_fenetre_min)
   order by at desc offset c.global_max - 1 limit 1;
  if v_jusqu is not null then
    insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'bloque');
    return jsonb_build_object('ok', false, 'raison', 'bloque', 'jusqu_a', v_jusqu);
  end if;

  -- cet appareil : essais ratés depuis sa dernière réussite, dans la durée de blocage
  select count(*), max(at) + make_interval(mins => c.blocage_min) into v_n, v_jusqu from public.super_essais e
   where e.empreinte = p_empreinte and e.resultat = 'rate' and e.at > now() - make_interval(mins => c.blocage_min)
     and e.at > coalesce((select max(at) from public.super_essais o where o.empreinte = p_empreinte and o.resultat = 'ok'), '-infinity');
  if v_n >= c.essais_max then
    insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'bloque');
    return jsonb_build_object('ok', false, 'raison', 'bloque', 'jusqu_a', v_jusqu);
  end if;

  if p_code is null or length(p_code) not between 1 and 64 or extensions.crypt(p_code, c.code_hash) <> c.code_hash then
    insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'rate');
    insert into public.super_journal (action, details) values ('entree_ratee', jsonb_build_object('appareil', left(p_empreinte, 12), 'essai', v_n + 1));
    if v_n + 1 >= c.essais_max then
      insert into public.super_journal (action, details) values ('entree_bloquee', jsonb_build_object('appareil', left(p_empreinte, 12), 'minutes', c.blocage_min));
    end if;
    if (select count(*) from public.super_essais where resultat = 'rate' and at > now() - make_interval(mins => c.global_fenetre_min)) = c.global_max then
      insert into public.super_journal (action, details) values ('entree_fermee_pour_tous', jsonb_build_object('minutes', c.global_fenetre_min));
    end if;
    if v_n + 1 >= c.essais_max then
      return jsonb_build_object('ok', false, 'raison', 'bloque', 'jusqu_a', now() + make_interval(mins => c.blocage_min));
    end if;
    return jsonb_build_object('ok', false, 'raison', 'code', 'restants', c.essais_max - v_n - 1);
  end if;

  -- bon code : mot de passe à usage unique (jamais stocké en clair) + ticket de 2 min pour enregistrer la session
  v_pw := encode(extensions.gen_random_bytes(32), 'hex');
  v_ticket := encode(extensions.gen_random_bytes(32), 'hex');
  update auth.users set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')), updated_at = now() where id = v_uid
    returning email into v_email;
  delete from public.super_tickets where user_id = v_uid;
  insert into public.super_tickets (hash, user_id, expire_le) values (encode(extensions.digest(v_ticket, 'sha256'), 'hex'), v_uid, now() + interval '2 minutes');
  insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'ok');
  insert into public.super_journal (acteur, action, details) values (v_uid, 'entree_reussie', jsonb_build_object('appareil', left(p_empreinte, 12)));
  return jsonb_build_object('ok', true, 'email', v_email, 'password', v_pw, 'ticket', v_ticket);
end;
$$;

-- Juste après l'entrée, la session ouverte par le serveur s'enregistre avec le ticket (une seule session à la fois).
create or replace function public.super_session_ouvrir(p_ticket text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_sid uuid := public.jwt_session_id(); v_h text; v_exp timestamptz; v_rates integer;
begin
  if v_uid is null or v_sid is null or not exists (select 1 from public.super_admins where user_id = v_uid) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  v_h := encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex');
  update public.super_tickets set utilise = true where hash = v_h and user_id = v_uid and not utilise and expire_le > now();
  if not found then raise exception 'ticket invalide ou expiré' using errcode = '42501'; end if;
  v_exp := now() + make_interval(hours => (select session_heures from public.super_config where id));
  v_rates := (select count(*) from public.super_essais where resultat = 'rate'
               and at > coalesce((select max(ouverte_le) from public.super_sessions where user_id = v_uid), '-infinity'));
  update public.super_sessions set fermee_le = now() where user_id = v_uid and fermee_le is null;
  insert into public.super_sessions (session_id, user_id, expire_le, essais_rates_avant) values (v_sid, v_uid, v_exp, v_rates)
    on conflict (session_id) do update set expire_le = excluded.expire_le, fermee_le = null, essais_rates_avant = excluded.essais_rates_avant;
  perform public.super_log('session_ouverte', null, jsonb_build_object('expire_le', v_exp));
  return jsonb_build_object('expire_le', v_exp, 'essais_rates', v_rates);
end;
$$;

create or replace function public.super_sortie() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.super_admins where user_id = auth.uid()) then raise exception 'non autorisé' using errcode = '42501'; end if;
  update public.super_sessions set fermee_le = now() where user_id = auth.uid() and session_id = public.jwt_session_id() and fermee_le is null;
  if found then perform public.super_log('session_fermee'); end if;
end;
$$;

create or replace function public.super_assert() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'réservé au super admin' using errcode = '42501'; end if;
end;
$$;

-- Ce que le tableau de bord affiche en haut : fin de session, essais ratés depuis la dernière visite, code trop court.
create or replace function public.super_moi() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.super_sessions; c public.super_config;
begin
  perform public.super_assert();
  select * into s from public.super_sessions where session_id = public.jwt_session_id();
  select * into c from public.super_config where id;
  return jsonb_build_object('expire_le', s.expire_le, 'essais_rates', s.essais_rates_avant, 'code_court', coalesce(c.code_longueur, 0) < 6,
    'code_change_le', c.code_change_le, 'essais_max', c.essais_max, 'blocage_min', c.blocage_min, 'global_max', c.global_max,
    'global_fenetre_min', c.global_fenetre_min, 'session_heures', c.session_heures);
end;
$$;

create or replace function public.super_code_changer(p_ancien text, p_nouveau text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_hash text := (select code_hash from public.super_config where id);
begin
  perform public.super_assert();
  if p_ancien is null or extensions.crypt(p_ancien, v_hash) <> v_hash then raise exception 'ancien code incorrect' using errcode = '22023'; end if;
  if p_nouveau is null or length(p_nouveau) not between 4 and 64 then raise exception 'nouveau code : 4 à 64 caractères' using errcode = '22023'; end if;
  if p_nouveau <> btrim(p_nouveau) then raise exception 'pas d''espace au début ni à la fin' using errcode = '22023'; end if;
  if p_nouveau = p_ancien then raise exception 'choisis un code différent de l''ancien' using errcode = '22023'; end if;
  update public.super_config set code_hash = extensions.crypt(p_nouveau, extensions.gen_salt('bf', 10)), code_longueur = length(p_nouveau), code_change_le = now() where id;
  perform public.super_log('code_change', null, jsonb_build_object('longueur', length(p_nouveau)));
end;
$$;

create or replace function public.super_journal_lire(p_limite integer default 100, p_avant bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return coalesce((select jsonb_agg(to_jsonb(j) order by j.id desc) from (
    select id, at, action, restaurant_id, details from public.super_journal
     where p_avant is null or id < p_avant order by id desc limit least(greatest(coalesce(p_limite, 100), 1), 500)) j), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------- mise en service (base seulement, jamais depuis l'app) ---
-- Crée le compte technique une seule fois. Adresse interne aléatoire (aucun mail), mot de passe aléatoire inconnu de tous.
create or replace function public.super_compte_initialiser() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (select user_id from public.super_admins order by created_at limit 1); v_email text;
begin
  if v_id is not null then return v_id; end if;
  v_id := gen_random_uuid();
  v_email := 'super-' || encode(extensions.gen_random_bytes(6), 'hex') || '@admin.invalid';
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf')), now(),
          '{"provider": "email", "providers": ["email"]}'::jsonb, '{"prenom": "Super admin"}'::jsonb, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  delete from public.membres where user_id = v_id; -- l'inscription l'a peut-être rattaché au resto par défaut
  update public.profiles set restaurant_id = null where id = v_id;
  insert into public.super_admins (user_id) values (v_id);
  insert into public.super_journal (acteur, action) values (v_id, 'compte_cree');
  return v_id;
end;
$$;

-- Pose le code d'accès initial, une seule fois (refuse s'il existe déjà : ensuite, on le change depuis le tableau de bord).
create or replace function public.super_code_initialiser(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select code_hash from public.super_config where id) is not null then raise exception 'code déjà posé' using errcode = '42501'; end if;
  if p_code is null or length(p_code) not between 4 and 64 then raise exception 'code : 4 à 64 caractères' using errcode = '22023'; end if;
  update public.super_config set code_hash = extensions.crypt(p_code, extensions.gen_salt('bf', 10)), code_longueur = length(p_code), code_change_le = now() where id;
  insert into public.super_journal (action, details) values ('code_initialise', jsonb_build_object('longueur', length(p_code)));
end;
$$;

-- ------------------------------------------------------------------------------ droits ---
revoke all on function public.super_journal_immuable(), public.super_pas_membre(), public.super_sans_resto(), public.super_log(text, uuid, jsonb),
  public.jwt_session_id(), public.is_super_admin(), public.is_super_account(), public.is_platform_admin(), public.super_entree(text, text, text), public.super_session_ouvrir(text),
  public.super_sortie(), public.super_assert(), public.super_moi(), public.super_code_changer(text, text), public.super_journal_lire(integer, bigint),
  public.super_compte_initialiser(), public.super_code_initialiser(text) from public, anon, authenticated;
grant execute on function public.super_entree(text, text, text) to anon, authenticated;
grant execute on function public.is_super_admin(), public.is_super_account(), public.is_platform_admin(), public.jwt_session_id(), public.super_session_ouvrir(text), public.super_sortie(),
  public.super_moi(), public.super_code_changer(text, text), public.super_journal_lire(integer, bigint) to authenticated;
