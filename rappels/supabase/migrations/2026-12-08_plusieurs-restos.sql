-- PLUSIEURS RESTAURANTS — étapes 0 à 3 : sauvegarde, restos et membres, restaurant_id partout, étanchéité.
-- À coller dans Supabase (SQL Editor) puis « Run ». Rejouable sans risque. Ne supprime AUCUNE donnée.
-- Rien ne change à l'écran pour #hb : il devient le resto n°1, toutes ses lignes reçoivent son identifiant.

-- =============================================================================
--  0) SAUVEGARDE : une copie de chaque table, prise AVANT tout changement, dans le schéma « sauvegarde_2026_12_08 »
--     (invisible pour l'app). Pour la supprimer plus tard, une fois tout vérifié :
--       drop schema sauvegarde_2026_12_08 cascade;
-- =============================================================================
create schema if not exists sauvegarde_2026_12_08;
revoke all on schema sauvegarde_2026_12_08 from public;
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    if to_regclass(format('sauvegarde_2026_12_08.%I', r.tablename)) is null then
      execute format('create table sauvegarde_2026_12_08.%I as table public.%I', r.tablename, r.tablename);
    end if;
  end loop;
end $$;

-- =============================================================================
--  PLUSIEURS RESTAURANTS (étapes 1 à 3) : une seule app, chaque resto cloisonné
--  · restaurants : la fiche de chaque resto (nom, sigle, logo, couleurs, fuseau, horaires, relève, catégories)
--  · membres     : qui travaille où, avec quel rôle (responsable / caissier) ; une personne peut être dans plusieurs restos
--  · profiles.restaurant_id = le resto ACTIF de la personne ; profiles.role = son rôle DANS ce resto (copie tenue à jour)
--  · chaque donnée métier porte un restaurant_id, rempli automatiquement et impossible à changer ensuite
--  · toutes les règles d'accès et fonctions vérifient « membre de ce resto » : un resto ne voit jamais les données d'un autre
-- =============================================================================

-- ------------------------------------------------------------ 1) restaurants, membres, admins ---
create table if not exists public.restaurants (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  nom             text not null check (length(btrim(nom)) between 1 and 60),
  sigle           text not null default '#' check (length(sigle) between 1 and 6),       -- logo texte quand il n'y a pas d'image
  adresse         text check (adresse is null or length(adresse) <= 200),
  logo_url        text check (logo_url is null or length(logo_url) <= 500),
  couleurs        jsonb not null default '{}'::jsonb,
  fuseau          text not null default 'Europe/Paris',
  ouverture_min   smallint not null default 660 check (ouverture_min between 0 and 1439),   -- 11h00
  fin_service_min smallint not null default 120 check (fin_service_min between 0 and 1439), -- 02h00 (le lendemain si avant l'ouverture)
  prep_min        smallint not null default 630 check (prep_min between 0 and 1439),        -- 10h30 : premières tâches possibles
  releve_min      smallint not null default 1110 check (releve_min between 0 and 1439),     -- relève Jour → Soir (18h30)
  categories      text[] not null default array['Caisse', 'Salle', 'Stock', 'Hygiène', 'Autre'],
  par_defaut      boolean not null default false,   -- resto qui accueille les nouveaux comptes (en attendant les invitations)
  actif           boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists restaurants_un_seul_par_defaut on public.restaurants (par_defaut) where par_defaut;

create table if not exists public.membres (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  role          text not null default 'caissier' check (role in ('caissier', 'responsable')),
  actif         boolean not null default true,
  created_at    timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
create index if not exists membres_user_idx on public.membres (user_id);

-- Administrateurs de la plateforme : créent les restos (écran admin, plus tard). Ne lisent PAS les données des restos.
create table if not exists public.admins_plateforme (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Réglages chiffrés PAR RESTO (relances, délais…). Vide au départ : chaque resto utilise alors les valeurs communes d'app_config
-- (celles de #hb aujourd'hui) ; un resto pourra avoir les siennes (écran admin, étape 8).
create table if not exists public.restaurant_config (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  key           text not null,
  value         integer not null check (value >= 0),
  primary key (restaurant_id, key)
);
-- Compte de test du mode test, PAR RESTO (pour #hb, resto par défaut, l'ancienne table test_config reste utilisée).
create table if not exists public.restaurant_test_config (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  test_user     uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now()
);

alter table public.profiles add column if not exists restaurant_id uuid references public.restaurants (id) on delete set null;

-- #hb devient le premier resto, avec ses valeurs actuelles (rien n'est supprimé ni recréé).
insert into public.restaurants (slug, nom, sigle, adresse, couleurs, fuseau, ouverture_min, fin_service_min, prep_min, releve_min, par_defaut)
select 'hb', 'Hashtag Bangers', '#HB', '75 Grande Rue, Roubaix',
       '{"primary": "#ff1f6e", "primaryDeep": "#c80a4e", "primarySoft": "#ffe3ee", "ink": "#141414", "mute": "#62626b", "line": "#f0dde5", "canvas": "#fff8fb"}'::jsonb,
       'Europe/Paris', 660, 120, 630, coalesce((select value from public.app_config where key = 'handover_min'), 1110), true
 where not exists (select 1 from public.restaurants);

do $$
declare hb uuid := (select id from public.restaurants where par_defaut limit 1);
begin
  if hb is null then return; end if;
  -- (seulement les personnes qui ne sont encore membres d'aucun resto : rejouer la migration ne change rien)
  insert into public.membres (restaurant_id, user_id, role)
    select hb, p.id, p.role from public.profiles p where not exists (select 1 from public.membres m where m.user_id = p.id) on conflict do nothing;
  update public.profiles p set restaurant_id = hb
   where p.restaurant_id is null and exists (select 1 from public.membres m where m.user_id = p.id and m.restaurant_id = hb and m.actif);
  -- le(s) responsable(s) actuel(s) deviennent administrateurs de la plateforme
  if not exists (select 1 from public.admins_plateforme) then
    insert into public.admins_plateforme (user_id) select p.id from public.profiles p where p.role = 'responsable' on conflict do nothing;
  end if;
end $$;

-- ------------------------------------------------------------------- 2) fonctions d'aide ---
-- Resto ACTIF d'une personne (null si elle n'en a pas, ou si elle n'y est plus membre active).
create or replace function public.resto_of(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.restaurant_id from public.profiles p
   where p.id = p_user
     and exists (select 1 from public.membres m where m.user_id = p.id and m.restaurant_id = p.restaurant_id and m.actif);
$$;
create or replace function public.current_resto() returns uuid
language sql stable security definer set search_path = '' as $$
  select public.resto_of(auth.uid());
$$;
-- Rôle d'une personne dans SON resto actif.
create or replace function public.role_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.membres m join public.profiles p on p.id = m.user_id and p.restaurant_id = m.restaurant_id
   where m.user_id = p_user and m.actif;
$$;
-- Même resto que la personne connectée (toujours faux sans connexion ou sans resto).
create or replace function public.same_resto(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.resto_of(p_user) = public.current_resto(), false);
$$;
create or replace function public.default_resto() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.restaurants where par_defaut limit 1;
$$;
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins_plateforme where user_id = auth.uid());
$$;
-- Réglage chiffré d'un resto (puis l'ancienne valeur commune, puis la valeur par défaut).
create or replace function public.cfg(p_resto uuid, p_key text, p_default integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.restaurant_config where restaurant_id = p_resto and key = p_key),
                  (select value from public.app_config where key = p_key), p_default);
$$;
create or replace function public.handover_of(p_resto uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select releve_min from public.restaurants where id = p_resto),
                  (select value from public.app_config where key = 'handover_min'), 1110);
$$;

-- ------------------------------------------------ 3) rôle : membres ⇄ profiles (copie à jour) ---
create or replace function public.sync_profile_from_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_next record;
begin
  if tg_op = 'DELETE' or not new.actif then
    -- plus membre (ou désactivé) du resto actif : on passe à un autre resto dont il est membre, sinon plus aucun
    select m.restaurant_id, m.role into v_next from public.membres m
     where m.user_id = coalesce(new.user_id, old.user_id) and m.actif and m.restaurant_id <> coalesce(new.restaurant_id, old.restaurant_id)
     order by m.created_at limit 1;
    update public.profiles set restaurant_id = v_next.restaurant_id, role = coalesce(v_next.role, 'caissier')
     where id = coalesce(new.user_id, old.user_id) and restaurant_id = coalesce(new.restaurant_id, old.restaurant_id);
    return coalesce(new, old);
  end if;
  update public.profiles set role = new.role where id = new.user_id and restaurant_id = new.restaurant_id and role is distinct from new.role;
  update public.profiles set restaurant_id = new.restaurant_id, role = new.role where id = new.user_id and restaurant_id is null;
  return new;
end;
$$;
drop trigger if exists membres_sync_profile on public.membres;
create trigger membres_sync_profile after insert or update or delete on public.membres
  for each row execute function public.sync_profile_from_member();

-- La commande documentée « update public.profiles set role = 'responsable' where email = … » continue de marcher :
-- elle change le rôle dans le resto actif de la personne.
create or replace function public.sync_member_from_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.restaurant_id is not null and new.role is distinct from old.role then
    update public.membres set role = new.role where user_id = new.id and restaurant_id = new.restaurant_id and role is distinct from new.role;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_sync_member on public.profiles;
create trigger profiles_sync_member after update of role on public.profiles
  for each row execute function public.sync_member_from_profile();

-- Changer de resto actif : seulement vers un resto dont on est membre ; le rôle suit.
create or replace function public.profile_resto_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.restaurant_id is distinct from old.restaurant_id and new.restaurant_id is not null then
    select m.role into new.role from public.membres m where m.user_id = new.id and m.restaurant_id = new.restaurant_id and m.actif;
    if not found then raise exception 'pas membre de ce resto' using errcode = '42501'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_resto_guard on public.profiles;
create trigger profiles_resto_guard before update of restaurant_id on public.profiles
  for each row execute function public.profile_resto_guard();

-- Nouveau compte : il rejoint le resto « par défaut » comme caissier (les invitations par resto arrivent à l'étape 4).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := (select id from public.restaurants where par_defaut and actif limit 1);
begin
  insert into public.profiles (id, email, prenom, restaurant_id)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'prenom'), ''), 'Caissier'), 30),
    v_resto
  );
  insert into public.settings (user_id) values (new.id);
  if v_resto is not null then
    insert into public.membres (restaurant_id, user_id, role) values (v_resto, new.id, 'caissier') on conflict do nothing;
  end if;
  return new;
end;
$$;

-- ---------------------------------------- 4) restaurant_id sur chaque donnée métier (étape 2) ---
create or replace function public.set_resto_current() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.current_resto(), public.resto_of(new.user_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_from_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce((select restaurant_id from public.tasks where id = new.task_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_from_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.resto_of(new.user_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_outbox() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce((select restaurant_id from public.tasks where id = new.task_id), public.resto_of(new.user_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_anomaly() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.resto_of(new.user_id), public.current_resto(), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_from_mission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce((select restaurant_id from public.missions where id = new.mission_id), new.restaurant_id);
  return new;
end;
$$;
-- Une fois posé, le resto d'une ligne ne change plus (même par un appel direct à l'API).
create or replace function public.keep_resto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := old.restaurant_id;
  return new;
end;
$$;

do $$
declare
  hb uuid := (select id from public.restaurants where par_defaut limit 1);
  t record;
begin
  for t in select * from (values
      ('tasks', 'set_resto_current', true), ('missions', 'set_resto_current', true),
      ('task_done', 'set_resto_from_task', true), ('task_shares', 'set_resto_from_task', true), ('task_claims', 'set_resto_from_task', true),
      ('task_progress', 'set_resto_from_task', true), ('task_occurrences', 'set_resto_from_task', true), ('task_outcomes', 'set_resto_from_task', true),
      ('task_events', 'set_resto_from_task', true), ('task_transfers', 'set_resto_from_task', true),
      ('push_outbox', 'set_resto_outbox', true), ('service_reports', 'set_resto_from_user', true), ('service_closures', 'set_resto_from_user', true),
      ('planning_days', 'set_resto_from_user', true), ('planning_log', 'set_resto_from_user', true),
      ('mission_sends', 'set_resto_from_mission', true), ('anomalies', 'set_resto_anomaly', false)
    ) as x(tbl, fn, required)
  loop
    execute format('alter table public.%I add column if not exists restaurant_id uuid references public.restaurants (id) on delete cascade', t.tbl);
    if hb is not null then execute format('update public.%I set restaurant_id = %L where restaurant_id is null', t.tbl, hb); end if;
    if t.required then execute format('alter table public.%I alter column restaurant_id set not null', t.tbl); end if;
    execute format('create index if not exists %I on public.%I (restaurant_id)', t.tbl || '_resto_idx', t.tbl);
    execute format('drop trigger if exists %I on public.%I', t.tbl || '_set_resto', t.tbl);
    execute format('create trigger %I before insert on public.%I for each row execute function public.%I()', t.tbl || '_set_resto', t.tbl, t.fn);
    execute format('drop trigger if exists %I on public.%I', t.tbl || '_keep_resto', t.tbl);
    execute format('create trigger %I before update on public.%I for each row execute function public.keep_resto()', t.tbl || '_keep_resto', t.tbl);
  end loop;
end $$;

-- ------------------------------------------------------------- 5) droits des nouvelles tables ---
alter table public.restaurants            enable row level security;
alter table public.membres                enable row level security;
alter table public.admins_plateforme      enable row level security;
alter table public.restaurant_config      enable row level security;
alter table public.restaurant_test_config enable row level security;

drop policy if exists restaurants_select on public.restaurants;
create policy restaurants_select on public.restaurants for select to authenticated
  using (public.is_platform_admin() or exists (select 1 from public.membres m where m.restaurant_id = restaurants.id and m.user_id = auth.uid() and m.actif));
drop policy if exists membres_select on public.membres;
create policy membres_select on public.membres for select to authenticated
  using (user_id = auth.uid() or (public.is_manager() and restaurant_id = public.current_resto()));
drop policy if exists admins_select on public.admins_plateforme;
create policy admins_select on public.admins_plateforme for select to authenticated using (user_id = auth.uid());

revoke all on public.restaurants, public.membres, public.admins_plateforme, public.restaurant_config, public.restaurant_test_config from public, anon, authenticated;
grant select on public.restaurants, public.membres, public.admins_plateforme to authenticated;
-- (pas d'écriture directe : l'écran admin passera par des fonctions contrôlées, étape 8)

-- Resto d'une tâche, et « cette tâche est-elle dans MON resto ? »
create or replace function public.task_resto(p_task uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select restaurant_id from public.tasks where id = p_task;
$$;
create or replace function public.task_in_my_resto(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.task_resto(p_task) = public.current_resto(), false);
$$;

-- ---------------------------------------------- 6) qui est qui : toujours DANS le resto actif ---
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(auth.uid()) = 'responsable', false);
$$;
-- Caissier / travailleur / responsable : vrai seulement s'il est du MÊME resto que la personne connectée
-- (sans connexion — planificateur — on regarde seulement son rôle dans son resto actif).
create or replace function public.is_cashier(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(uid) = 'caissier', false) and (auth.uid() is null or public.same_resto(uid));
$$;
create or replace function public.is_worker(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(uid) in ('caissier', 'responsable'), false) and (auth.uid() is null or public.same_resto(uid));
$$;
create or replace function public.is_manager_id(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(p_user) = 'responsable', false) and (auth.uid() is null or public.same_resto(p_user));
$$;

create or replace function public.owns_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks where id = p_task and user_id = auth.uid() and restaurant_id = public.current_resto());
$$;
create or replace function public.is_shared_with_me(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid());
$$;
create or replace function public.is_transferred_to_me(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid());
$$;
create or replace function public.can_act_on_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and (public.owns_task(p_task)
    or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted')
    or exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid() and status = 'accepted'));
$$;
create or replace function public.can_act_on_task_date(p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and (public.owns_task(p_task)
      or public.receives_task(auth.uid(), p_task, p_date)
      or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted')
      or exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid() and status = 'accepted'));
$$;
-- Un caissier reçoit la tâche ce jour-là : tâche de SON resto actif, qui le vise ou vise son équipe d'après son planning.
create or replace function public.receives_task(p_user uuid, p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_worker(p_user) and public.task_applies_on(p_task, p_date)
     and exists (
       select 1 from public.tasks t
        where t.id = p_task and not t.is_test and t.restaurant_id = public.resto_of(p_user)
          and (t.target_user is null or t.target_user = p_user)
          and case public.plan_letter(p_user, p_date)
                when 'J' then t.team in ('jour', 'both')
                when 'S' then t.team in ('soir', 'both')
                else false end
     );
$$;
create or replace function public.sees_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_cashier(auth.uid()) and exists (
    select 1 from public.tasks t
     where t.id = p_task and not t.archived and not t.is_test and t.restaurant_id = public.current_resto()
       and (t.target_user = auth.uid()
         or (t.target_user is null and case t.team
               when 'jour' then public.plan_has(auth.uid(), 'J')
               when 'soir' then public.plan_has(auth.uid(), 'S')
               else public.plan_has(auth.uid(), 'J') or public.plan_has(auth.uid(), 'S') end))
  );
$$;
-- Le planning d'une personne : celui de son resto actif.
create or replace function public.plan_letter(p_user uuid, p_date date) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select d.team from public.planning_days d where d.user_id = p_user and d.service_date = p_date and d.restaurant_id = public.resto_of(p_user)),
    (select nullif(substr(s.schedule, extract(isodow from p_date)::int, 1), '-') from public.settings s where s.user_id = p_user)
  );
$$;
create or replace function public.plan_has(p_user uuid, p_letter text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.settings s where s.user_id = p_user and position(p_letter in coalesce(s.schedule, '')) > 0)
      or exists (select 1 from public.planning_days d where d.user_id = p_user and d.team = p_letter and d.restaurant_id = public.resto_of(p_user));
$$;

-- Mode test : un compte de test PAR RESTO (#hb, resto par défaut, garde l'ancienne table test_config).
create or replace function public.test_user_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when public.current_resto() is null then null
    when public.current_resto() = public.default_resto() then
      (select c.test_user from public.test_config c where c.id and public.resto_of(c.test_user) = public.current_resto())
    else (select test_user from public.restaurant_test_config where restaurant_id = public.current_resto())
  end;
$$;
create or replace function public.is_test_viewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.test_user_id() = auth.uid(), false);
$$;

-- Relève : réglage du resto actif.
create or replace function public.get_handover() returns integer
language sql stable security definer set search_path = '' as $$
  select public.handover_of(public.current_resto());
$$;
create or replace function public.set_handover(p_min integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_min not in (1080, 1110) then raise exception 'relève invalide' using errcode = '22023'; end if;
  update public.restaurants set releve_min = p_min, updated_at = now() where id = public.current_resto();
end;
$$;

-- ----------------------------------------------------- 7) lectures : toujours dans MON resto ---
create or replace function public.shared_with_me() returns table (task_id uuid, owner_prenom text, status text, mode text)
language sql stable security definer set search_path = '' as $$
  select s.task_id, p.prenom, s.status, t.share_mode
    from public.task_shares s
    join public.tasks t on t.id = s.task_id
    join public.profiles p on p.id = t.user_id
   where s.recipient_id = auth.uid() and t.restaurant_id = public.current_resto();
$$;
create or replace function public.my_outcomes(p_since date) returns table (task_id uuid, service_date date, status text, reason text)
language sql stable security definer set search_path = '' as $$
  select o.task_id, o.service_date, o.status, o.reason from public.task_outcomes o
   where o.user_id = auth.uid() and o.service_date >= p_since and o.restaurant_id = public.current_resto();
$$;
create or replace function public.next_team_members(p_date date, p_team text) returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom
    from public.profiles p
   where auth.uid() is not null and p.id <> auth.uid() and p.restaurant_id = public.current_resto() and public.is_worker(p.id)
     and public.plan_letter(p.id, p_date) = case p_team when 'jour' then 'J' when 'soir' then 'S' else '?' end
   order by p.prenom;
$$;
create or replace function public.transfers_overview(p_since date)
returns table (id uuid, group_id uuid, task_id uuid, service_date date, target_date date, target_team text, from_user uuid, from_prenom text, to_user uuid, to_prenom text, whole_team boolean, message text, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.group_id, t.task_id, t.service_date, t.target_date, t.target_team, t.from_user, pf.prenom, t.to_user, pt.prenom, t.whole_team, t.message, t.status, t.created_at
    from public.task_transfers t
    join public.profiles pf on pf.id = t.from_user
    join public.profiles pt on pt.id = t.to_user
   where (t.from_user = auth.uid() or t.to_user = auth.uid()) and t.target_date >= p_since and t.restaurant_id = public.current_resto()
   order by t.created_at;
$$;
create or replace function public.colleagues() returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom from public.profiles p
   where public.is_manager() and p.restaurant_id = public.current_resto() and public.is_cashier(p.id) and p.id <> auth.uid()
   order by p.prenom;
$$;
create or replace function public.claims_overview(p_dates date[])
returns table (task_id uuid, service_date date, user_id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select c.task_id, c.service_date, c.user_id, p.prenom
    from public.task_claims c join public.profiles p on p.id = c.user_id
   where c.service_date = any (p_dates) and c.restaurant_id = public.current_resto()
     and (public.is_manager() or public.can_act_on_task_date(c.task_id, c.service_date));
$$;
create or replace function public.my_closures(p_since date) returns table (service_date date, team text, total integer, done integer, missed integer, declined integer, handed integer, abandoned integer, missed_tasks jsonb, closed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.service_date, c.team, c.total, c.done, c.missed, c.declined, c.handed, c.abandoned, c.missed_tasks, c.closed_at
    from public.service_closures c
   where auth.uid() is not null and c.user_id = auth.uid() and c.service_date >= p_since and c.restaurant_id = public.current_resto()
   order by c.service_date desc, c.team;
$$;

-- ------------------------------------------- 8) fonctions limitées au resto (étape 3) ---
create or replace function public.transfer_respond(p_id uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t record;
  v_taker uuid;
  v_name text;
  v_start timestamptz;
  v_at timestamptz;
  v_handover integer;
begin
  select * into t from public.task_transfers where id = p_id and to_user = me for update;
  if not found then raise exception 'non autorisé' using errcode = '42501'; end if;
  if t.status <> 'pending' then
    if t.status = 'closed' then
      select p.prenom into v_name from public.task_transfers x join public.profiles p on p.id = x.to_user where x.group_id = t.group_id and x.status = 'accepted' limit 1;
      return jsonb_build_object('ok', false, 'taken_by', coalesce(v_name, 'Un collègue'));
    end if;
    return jsonb_build_object('ok', false, 'state', t.status);
  end if;

  if p_accept then
    perform 1 from public.task_transfers where group_id = t.group_id for update;
    select to_user into v_taker from public.task_transfers where group_id = t.group_id and status = 'accepted' limit 1;
    if v_taker is not null then
      update public.task_transfers set status = 'closed', responded_at = now() where id = t.id;
      select prenom into v_name from public.profiles where id = v_taker;
      return jsonb_build_object('ok', false, 'taken_by', v_name);
    end if;
    update public.task_transfers set status = 'accepted', responded_at = now() where id = t.id;
    update public.task_transfers set status = 'closed', responded_at = now() where group_id = t.group_id and id <> t.id and status = 'pending';
    perform public.log_event(t.task_id, me, t.target_date, 'transfer_accepted', me, (select prenom from public.profiles where id = t.from_user));
    -- un rappel part au début de son équipe (ou tout de suite si elle a déjà commencé)
    v_handover := public.handover_of(t.restaurant_id);
    v_start := ((t.target_date::timestamp + make_interval(mins => case when t.target_team = 'jour' then 660 else coalesce(v_handover, 1110) end)) at time zone 'Europe/Paris');
    v_at := date_trunc('minute', greatest(now(), v_start));
    insert into public.task_occurrences (task_id, user_id, slot_at, service_date, status, postponed_until, reason)
      values (t.task_id, me, v_at, t.target_date, 'postponed', v_at, 'transfer')
      on conflict (task_id, user_id, slot_at) do update set status = 'postponed', postponed_until = excluded.postponed_until, reason = 'transfer', updated_at = now();
  else
    update public.task_transfers set status = 'declined', responded_at = now() where id = t.id;
    perform public.log_event(t.task_id, me, t.target_date, 'transfer_declined', me);
    perform public.transfer_finalize(t.group_id, 'declined');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.push_bilan_reminders(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_out jsonb;
begin
  perform public.push_assert(p_secret);
  with due as (
    select r.user_id, r.service_date, r.team from public.service_reports r
     where r.reminded_at is null and r.opened_at is null and r.sent_at <= now() - make_interval(mins => public.cfg(r.restaurant_id, 'bilan_reminder_min', 10))
       for update of r skip locked
  ), upd as (
    update public.service_reports r set reminded_at = now() from due
     where r.user_id = due.user_id and r.service_date = due.service_date and r.team = due.team
    returning r.user_id, r.service_date, r.team
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'service_date', u.service_date, 'team', u.team,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_out from upd u;
  return v_out;
end;
$$;

create or replace function public.test_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tu uuid; v_name text;
begin
  perform public.test_guard();
  v_tu := public.test_user_id();
  select prenom into v_name from public.profiles where id = v_tu;
  return jsonb_build_object(
    'server_now', now(),
    'planner', (select to_jsonb(p) - 'id' from public.planner_state p where id),
    'pending', jsonb_build_object(
      'outbox', (select count(*) from public.push_outbox where sent_at is null and not is_test and restaurant_id = public.current_resto()),
      'postponed_due', (select count(*) from public.task_occurrences o join public.tasks t on t.id = o.task_id where o.status = 'postponed' and o.postponed_until <= now() and not t.is_test and t.restaurant_id = public.current_resto()),
      'relances_due', (select count(*) from public.task_occurrences o join public.tasks t on t.id = o.task_id where o.status = 'sent' and not t.is_test and o.last_sent_at <= now() - interval '5 minutes' and t.restaurant_id = public.current_resto()),
      'transfers', (select count(*) from public.task_transfers where status = 'pending' and restaurant_id = public.current_resto())),
    'subs', jsonb_build_object('mine', (select count(*) from public.push_subscriptions where user_id = auth.uid()), 'test', (select count(*) from public.push_subscriptions where user_id = v_tu)),
    'test_user', case when v_tu is null then null else jsonb_build_object('id', v_tu, 'prenom', v_name) end,
    'test_tasks', (select count(*) from public.tasks where is_test and restaurant_id = public.current_resto()),
    'anomalies', (select count(*) from public.anomalies where restaurant_id = public.current_resto())
  );
end;
$$;

create or replace function public.test_set_account(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text;
begin
  perform public.test_guard();
  if p_email is null or btrim(p_email) = '' then
    if public.current_resto() = public.default_resto() then update public.test_config set test_user = null, updated_at = now() where id;
    else insert into public.restaurant_test_config (restaurant_id, test_user) values (public.current_resto(), null)
      on conflict (restaurant_id) do update set test_user = null, updated_at = now();
    end if;
    return jsonb_build_object('ok', true, 'test_user', null);
  end if;
  select id, prenom into v_id, v_name from public.profiles where lower(email) = lower(btrim(p_email)) and public.is_cashier(id) and id <> auth.uid();
  if v_id is null then raise exception 'aucun caissier avec cet email' using errcode = 'P0001'; end if;
  if public.current_resto() = public.default_resto() then update public.test_config set test_user = v_id, updated_at = now() where id;
  else insert into public.restaurant_test_config (restaurant_id, test_user) values (public.current_resto(), v_id)
    on conflict (restaurant_id) do update set test_user = excluded.test_user, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'test_user', jsonb_build_object('id', v_id, 'prenom', v_name));
end;
$$;

create or replace function public.test_sim_occurrence(p_task uuid, p_user uuid, p_date date, p_slot timestamptz default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test and restaurant_id = public.current_resto()) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  if p_user is distinct from auth.uid() and p_user is distinct from public.test_user_id() then raise exception 'utilisateur non autorisé pour un test' using errcode = '42501'; end if;
  return public.claim_occurrence(p_user, p_task, p_date, coalesce(p_slot, date_trunc('second', now())));
end;
$$;

create or replace function public.test_age(p_task uuid, p_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test and restaurant_id = public.current_resto()) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  update public.task_occurrences set
    last_sent_at = last_sent_at - make_interval(secs => p_seconds),
    first_sent_at = first_sent_at - make_interval(secs => p_seconds),
    postponed_until = postponed_until - make_interval(secs => p_seconds)
  where task_id = p_task;
  update public.task_transfers set expires_at = expires_at - make_interval(secs => p_seconds) where task_id = p_task;
end;
$$;

create or replace function public.test_inspect(p_task uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test and restaurant_id = public.current_resto()) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  return jsonb_build_object(
    'occurrences', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'status', status, 'reminders', reminders, 'reason', reason, 'postponed_until', postponed_until, 'service_date', service_date) order by first_sent_at), '[]'::jsonb) from public.task_occurrences where task_id = p_task),
    'outcomes', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'status', status, 'reason', reason, 'service_date', service_date)), '[]'::jsonb) from public.task_outcomes where task_id = p_task),
    'done', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'service_date', service_date)), '[]'::jsonb) from public.task_done where task_id = p_task),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'service_date', service_date)), '[]'::jsonb) from public.task_claims where task_id = p_task),
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('recipient_id', recipient_id, 'status', status)), '[]'::jsonb) from public.task_shares where task_id = p_task),
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to_user', to_user, 'status', status, 'whole_team', whole_team) order by created_at), '[]'::jsonb) from public.task_transfers where task_id = p_task),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'action', action, 'actor_id', actor_id, 'detail', detail, 'at', created_at) order by id), '[]'::jsonb) from public.task_events where task_id = p_task),
    'outbox', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'kind', kind, 'sent', sent_at is not null, 'is_test', is_test) order by id), '[]'::jsonb) from public.push_outbox where task_id = p_task)
  );
end;
$$;

create or replace function public.test_followups(p_delay_seconds integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.followups_run_resto(make_interval(secs => greatest(p_delay_seconds, 1)), public.cfg(public.current_resto(), 'relance_max', 6), true, public.current_resto());
end;
$$;

create or replace function public.test_notices() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.notices_run_resto(true, public.current_resto());
end;
$$;

create or replace function public.test_as(p_action text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  tu uuid := public.test_user_id();
  v_task uuid := nullif(p_args ->> 'task', '')::uuid;
  v_out jsonb;
begin
  perform public.test_guard();
  if tu is null then raise exception 'aucun compte de test désigné' using errcode = 'P0001'; end if;
  if p_action not in ('tasks', 'shared_with_me', 'transfers', 'respond_share', 'occ_act', 'transfer_respond', 'status') then
    raise exception 'action de test inconnue' using errcode = '22023';
  end if;
  -- toute action visant une tâche doit viser une tâche de TEST
  if v_task is not null and not exists (select 1 from public.tasks where id = v_task and is_test and restaurant_id = public.current_resto()) then
    raise exception 'ce n''est pas une tâche de test' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', tu::text, true);
  begin
    if p_action = 'tasks' then
      -- mêmes fonctions que la règle d'accès « tasks_select » (une fonction security definer ne passe pas par la RLS)
      v_out := (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'user_id', t.user_id)), '[]'::jsonb)
                  from public.tasks t
                 where t.restaurant_id = public.current_resto() and (t.user_id = tu or public.is_shared_with_me(t.id) or public.is_transferred_to_me(t.id))
                   and (not t.is_test or t.user_id = tu or tu = public.test_user_id()));
    elsif p_action = 'shared_with_me' then
      v_out := (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.shared_with_me() s);
    elsif p_action = 'transfers' then
      v_out := (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.transfers_overview(current_date - 3) x);
    elsif p_action = 'respond_share' then
      perform public.respond_share(v_task, (p_args ->> 'accept')::boolean);
      v_out := jsonb_build_object('ok', true);
    elsif p_action = 'occ_act' then
      v_out := public.occ_act(v_task, (p_args ->> 'date')::date, p_args ->> 'action', coalesce((p_args ->> 'minutes')::int, 10), p_args ->> 'reason');
    elsif p_action = 'transfer_respond' then
      v_out := public.transfer_respond((p_args ->> 'id')::uuid, (p_args ->> 'accept')::boolean);
    else
      v_out := public.my_status(v_task, (p_args ->> 'date')::date);
    end if;
  exception when others then
    perform set_config('request.jwt.claim.sub', me::text, true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', me::text, true);
  return coalesce(v_out, 'null'::jsonb);
end;
$$;

create or replace function public.test_cleanup() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_tasks integer; n_anom integer;
begin
  perform public.test_guard();
  delete from public.tasks where is_test and restaurant_id = public.current_resto();
  get diagnostics n_tasks = row_count;
  delete from public.anomalies where is_test and restaurant_id = public.current_resto();
  get diagnostics n_anom = row_count;
  return jsonb_build_object('tasks', n_tasks, 'anomalies', n_anom);
end;
$$;

create or replace function public.test_anomalies(p_limit integer default 100) returns table (id bigint, at timestamptz, prenom text, kind text, detail text, is_test boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return query select a.id, a.at, p.prenom, a.kind, a.detail, a.is_test from public.anomalies a left join public.profiles p on p.id = a.user_id where a.restaurant_id = public.current_resto() order by a.id desc limit least(greatest(p_limit, 1), 300);
end;
$$;

create or replace function public.test_clear_anomalies() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.test_guard();
  delete from public.anomalies where restaurant_id = public.current_resto();
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.test_scan() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_found jsonb := '[]'::jsonb; v_max integer := public.cfg(public.current_resto(), 'relance_max', 6); v_r uuid := public.current_resto();
begin
  perform public.test_guard();
  for r in
    select 'relance_sans_fin'::text as kind, o.user_id, format('« %s » : %s relances, toujours active', t.title, o.reminders) as detail
      from public.task_occurrences o join public.tasks t on t.id = o.task_id
     where o.status = 'sent' and o.reminders > v_max and not t.is_test and t.restaurant_id = v_r
    union all
    select 'relance_apres_action', o.user_id, format('« %s » : tâche faite ou refusée mais rappel encore actif depuis %s min', t.title, (extract(epoch from now() - o.last_sent_at) / 60)::int)
      from public.task_occurrences o join public.tasks t on t.id = o.task_id
     where o.status = 'sent' and not t.is_test and t.restaurant_id = v_r and o.last_sent_at < now() - interval '15 minutes'
       and (exists (select 1 from public.task_done d where d.task_id = o.task_id and d.user_id = o.user_id and d.service_date = o.service_date)
            or exists (select 1 from public.task_outcomes x where x.task_id = o.task_id and x.user_id = o.user_id and x.service_date = o.service_date))
    union all
    select 'transmission_sans_statut', x.user_id, format('« %s » : marquée transmise mais aucune transmission en cours', t.title)
      from public.task_outcomes x join public.tasks t on t.id = x.task_id
     where x.status = 'handed' and not t.is_test and t.restaurant_id = v_r
       and not exists (select 1 from public.task_transfers tr where tr.task_id = x.task_id and tr.from_user = x.user_id and tr.service_date = x.service_date and tr.status in ('pending', 'accepted'))
    union all
    select 'transmission_non_cloturee', tr.from_user, format('« %s » : transmission sans réponse depuis plus de 10 min après le délai', t.title)
      from public.task_transfers tr join public.tasks t on t.id = tr.task_id
     where tr.status = 'pending' and not t.is_test and t.restaurant_id = v_r and tr.expires_at < now() - interval '10 minutes'
    union all
    select 'notification_bloquee', b.user_id, format('« %s » : notification (%s) en attente depuis plus de 10 min', t.title, b.kind)
      from public.push_outbox b join public.tasks t on t.id = b.task_id
     where b.sent_at is null and not b.is_test and t.restaurant_id = v_r and b.created_at < now() - interval '10 minutes'
  loop
    if not exists (select 1 from public.anomalies a where a.kind = r.kind and a.detail = r.detail and a.at > now() - interval '1 hour' and a.restaurant_id = v_r) then
      insert into public.anomalies (kind, user_id, detail) values (r.kind, r.user_id, r.detail);
    end if;
    v_found := v_found || jsonb_build_object('kind', r.kind, 'detail', r.detail);
  end loop;
  return v_found;
end;
$$;

create or replace function public.followups_run_resto(p_delay interval, p_max integer, p_test boolean, p_resto uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_relances jsonb;
  v_postponed jsonb;
begin
  -- nettoyage : cochées, refusées / transmises / abandonnées, prises par un collègue, trop anciennes, plafond atteint
  update public.task_occurrences o set status = 'done', updated_at = now()
   where o.status in ('sent', 'seen', 'taken', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto)
     and exists (select 1 from public.task_done d where d.task_id = o.task_id and d.user_id = o.user_id and d.service_date = o.service_date);
  update public.task_occurrences o set status = 'dropped', reason = 'outcome', updated_at = now()
   where o.status in ('sent', 'seen', 'taken', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto)
     and exists (select 1 from public.task_outcomes x where x.task_id = o.task_id and x.user_id = o.user_id and x.service_date = o.service_date);
  update public.task_occurrences o set status = 'dropped', reason = 'taken_by_other', updated_at = now()
   where o.status in ('sent', 'seen', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto)
     and exists (select 1 from public.task_claims c where c.task_id = o.task_id and c.service_date = o.service_date and c.user_id <> o.user_id);
  update public.task_occurrences o set status = 'dropped', reason = 'expired', updated_at = now()
   where o.status = 'sent' and o.last_sent_at < now() - interval '3 hours'
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto);
  update public.task_occurrences o set status = 'dropped', reason = 'max', updated_at = now()
   where o.status = 'sent'
     and o.reminders >= coalesce(p_max, public.cfg(o.restaurant_id, 'relance_max', 6))
     and o.last_sent_at <= now() - coalesce(p_delay, make_interval(mins => public.cfg(o.restaurant_id, 'relance_delay_min', 5)))
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto);

  -- relances : seulement les rappels « envoyés » sans signe de vie. Une tâche « vue » ou « reportée » n'est JAMAIS relancée.
  with due as (
    select o.task_id, o.user_id, o.slot_at from public.task_occurrences o
      join public.tasks t on t.id = o.task_id
      join public.settings st on st.user_id = o.user_id
     where o.status = 'sent'
       and o.reminders < coalesce(p_max, public.cfg(o.restaurant_id, 'relance_max', 6))
       and o.last_sent_at <= now() - coalesce(p_delay, make_interval(mins => public.cfg(o.restaurant_id, 'relance_delay_min', 5)))
       and (p_resto is null or o.restaurant_id = p_resto)
       and t.is_test = p_test and not t.paused and st.notify
       and (p_test or exists (select 1 from public.push_subscriptions ps where ps.user_id = o.user_id))
       for update of o skip locked
  ), upd as (
    update public.task_occurrences o set reminders = o.reminders + 1, last_sent_at = now(), updated_at = now()
      from due where o.task_id = due.task_id and o.user_id = due.user_id and o.slot_at = due.slot_at
    returning o.task_id, o.user_id, o.service_date, o.reminders
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'task_id', u.task_id, 'service_date', u.service_date, 'n', u.reminders, 'title', t.title,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_relances from upd u join public.tasks t on t.id = u.task_id;

  -- tâches reportées arrivées à échéance (et tâches transmises dont l'équipe commence)
  with due as (
    select o.task_id, o.user_id, o.slot_at, o.reason as why from public.task_occurrences o
      join public.tasks t on t.id = o.task_id
      join public.settings st on st.user_id = o.user_id
     where o.status = 'postponed' and o.postponed_until <= now() and t.is_test = p_test and (p_resto is null or o.restaurant_id = p_resto) and not t.paused and st.notify
       and (p_test or exists (select 1 from public.push_subscriptions ps where ps.user_id = o.user_id))
       for update of o skip locked
  ), upd as (
    update public.task_occurrences o set status = 'sent', reminders = 0, last_sent_at = now(), postponed_until = null, updated_at = now()
      from due where o.task_id = due.task_id and o.user_id = due.user_id and o.slot_at = due.slot_at
    returning o.task_id, o.user_id, o.service_date, due.why as why
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'task_id', u.task_id, 'service_date', u.service_date, 'title', t.title, 'why', u.why,
           'who', (select p.prenom from public.task_transfers x join public.profiles p on p.id = x.from_user
                    where x.task_id = u.task_id and x.to_user = u.user_id and x.target_date = u.service_date and x.status = 'accepted' limit 1),
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_postponed from upd u join public.tasks t on t.id = u.task_id;

  return jsonb_build_object('relances', v_relances, 'postponed', v_postponed);
end;
$$;

create or replace function public.followups_run(p_delay interval, p_max integer, p_test boolean) returns jsonb
language sql security definer set search_path = '' as $$
  select public.followups_run_resto(p_delay, p_max, p_test, null);
$$;

create or replace function public.push_followups(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  return public.followups_run_resto(null, null, false, null);   -- délai et plafond de CHAQUE resto
end;
$$;

create or replace function public.notices_run_resto(p_test boolean, p_resto uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_shares jsonb; v_claims jsonb; v_outbox jsonb;
begin
  perform public.transfer_sweep();

  with upd as (
    update public.task_shares s set notified_at = now()
     where s.notified_at is null and s.status = 'pending'
       and (select t.is_test from public.tasks t where t.id = s.task_id) = p_test
       and (p_resto is null or s.restaurant_id = p_resto)
    returning s.task_id, s.recipient_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.recipient_id, 'task_id', u.task_id, 'title', t.title, 'owner_prenom', p.prenom,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.recipient_id))), '[]'::jsonb)
    into v_shares from upd u join public.tasks t on t.id = u.task_id join public.profiles p on p.id = t.user_id;

  -- « Prénom s'en occupe » : prévient les AUTRES caissiers qui reçoivent la tâche ce jour-là (jamais le responsable)
  with upd as (
    update public.task_claims c set notified_at = now()
     where c.notified_at is null and (select t.is_test from public.tasks t where t.id = c.task_id) = p_test
       and (p_resto is null or c.restaurant_id = p_resto)
    returning c.task_id, c.service_date, c.user_id
  ), parts as (
    select u.task_id, u.service_date, u.user_id as claimer, p.id as pid
      from upd u join public.profiles p on p.role in ('caissier', 'responsable') and p.id <> u.user_id and public.receives_task(p.id, u.task_id, u.service_date)
    union
    select u.task_id, u.service_date, u.user_id, s.recipient_id from upd u join public.task_shares s on s.task_id = u.task_id and s.status = 'accepted' and s.recipient_id <> u.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.pid, 'task_id', x.task_id, 'service_date', x.service_date, 'title', t.title, 'claimer_prenom', p.prenom,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = x.pid))), '[]'::jsonb)
    into v_claims from parts x join public.tasks t on t.id = x.task_id join public.profiles p on p.id = x.claimer;

  with upd as (
    update public.push_outbox b set sent_at = now()
     where b.sent_at is null and b.is_test = p_test and (p_resto is null or b.restaurant_id = p_resto)
    returning b.id, b.user_id, b.kind, b.task_id, b.service_date, b.who, b.detail
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'user_id', u.user_id, 'kind', u.kind, 'task_id', u.task_id, 'service_date', u.service_date, 'title', t.title, 'who', u.who, 'detail', u.detail,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id)) order by u.id), '[]'::jsonb)
    into v_outbox from upd u left join public.tasks t on t.id = u.task_id;

  return jsonb_build_object('shares', v_shares, 'claims', v_claims, 'outbox', v_outbox);
end;
$$;

create or replace function public.notices_run(p_test boolean) returns jsonb
language sql security definer set search_path = '' as $$
  select public.notices_run_resto(p_test, null);
$$;

create or replace function public.share_overview(p_task uuid, p_date date)
returns table (user_id uuid, prenom text, is_owner boolean, share_status text, progress text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() or not public.task_in_my_resto(p_task) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    with people as (
      select t.user_id as uid, true as owner, 'accepted'::text as st from public.tasks t where t.id = p_task
      union all
      select s.recipient_id, false, s.status from public.task_shares s where s.task_id = p_task
    )
    select pe.uid, pr.prenom, pe.owner, pe.st,
           case
             when exists (select 1 from public.task_done d where d.task_id = p_task and d.user_id = pe.uid and d.service_date = p_date) then 'done'
             when exists (select 1 from public.task_claims c where c.task_id = p_task and c.user_id = pe.uid and c.service_date = p_date) then 'taken'
             when exists (select 1 from public.task_progress g where g.task_id = p_task and g.user_id = pe.uid and g.service_date = p_date) then 'seen'
             else 'sent'
           end
      from people pe join public.profiles pr on pr.id = pe.uid
     order by pe.owner desc, pr.prenom;
end;
$$;

create or replace function public.my_status(p_task uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.task_in_my_resto(p_task) or not (public.can_act_on_task_date(p_task, p_date) or public.sees_task(p_task) or public.owns_task(p_task) or public.is_shared_with_me(p_task) or public.is_transferred_to_me(p_task)) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  return public.occ_status(auth.uid(), p_task, p_date) - 'last_at';
end;
$$;

create or replace function public.task_history(p_task uuid, p_date date) returns table (prenom text, action text, detail text, created_at timestamptz, concerned text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.task_in_my_resto(p_task) or not (public.is_manager() or public.can_act_on_task_date(p_task, p_date) or public.is_shared_with_me(p_task) or public.is_transferred_to_me(p_task)) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  return query
    select pa.prenom, e.action, e.detail, e.created_at, pu.prenom
      from public.task_events e
      left join public.profiles pa on pa.id = e.actor_id
      left join public.profiles pu on pu.id = e.user_id
     where e.task_id = p_task and e.service_date = p_date and (public.is_manager() or e.user_id = auth.uid())
     order by e.created_at, e.id;
end;
$$;

create or replace function public.service_overview(p_date date)
returns table (task_id uuid, title text, at_time text, team text, share_mode text, user_id uuid, prenom text, letter text, status text, reason text, handed_to text, postponed_until timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select t.id, t.title, t.at_time, t.team, t.share_mode, c.id, c.prenom, public.plan_letter(c.id, p_date),
           s.v ->> 'status', s.v ->> 'reason', s.v ->> 'handed_to', (s.v ->> 'postponed_until')::timestamptz, (s.v ->> 'last_at')::timestamptz
      from public.tasks t
      join public.profiles c on c.restaurant_id = public.current_resto() and public.is_worker(c.id)
      cross join lateral (select public.occ_status(c.id, t.id, p_date) as v) s
     where t.restaurant_id = public.current_resto() and not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
     order by t.at_time, t.title, c.prenom;
end;
$$;

create or replace function public.notify_planning_change(p_user uuid, p_actor uuid, p_date date, p_before text, p_after text) returns void
language plpgsql security definer set search_path = '' as $$
declare m uuid; v_name text; v_today date := public.current_service_date();
begin
  if p_before is not distinct from p_after then return; end if;
  if p_date < v_today or p_date > v_today + 1 then return; end if;
  if p_actor is null or p_actor <> p_user or not public.is_cashier(p_actor) then return; end if;   -- seulement quand le caissier lui-même agit
  select prenom into v_name from public.profiles where id = p_user;
  for m in select p.id from public.profiles p where p.restaurant_id = public.resto_of(p_user) and public.manager_wants_notice(p.id) loop
    insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail)
      values (m, 'planning', null, p_date, v_name,
        (case when p_date = v_today then 'Aujourd''hui' else 'Demain' end) || ' (' || to_char(p_date, 'DD/MM') || ') : ' || public.team_label(p_before) || ' → ' || public.team_label(p_after));
  end loop;
end;
$$;

create or replace function public.planning_history(p_user uuid default null, p_limit integer default 60)
returns table (id bigint, prenom text, actor text, service_date date, dow smallint, before_team text, after_team text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  if not public.is_manager() then p_user := auth.uid(); end if;
  return query
    select l.id, pu.prenom, pa.prenom, l.service_date, l.dow, l.before_team, l.after_team, l.at
      from public.planning_log l
      join public.profiles pu on pu.id = l.user_id
      left join public.profiles pa on pa.id = l.actor_id
     where (p_user is null or l.user_id = p_user) and l.restaurant_id = public.current_resto()
     order by l.at desc, l.id desc limit least(greatest(p_limit, 1), 200);
end;
$$;

create or replace function public.team_planning(p_from date, p_days integer default 7)
returns table (user_id uuid, prenom text, service_date date, team text, is_exception boolean, week_filled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select c.id, c.prenom, d::date, public.plan_letter(c.id, d::date),
           exists (select 1 from public.planning_days x where x.user_id = c.id and x.service_date = d::date and x.restaurant_id = c.restaurant_id),
           (select s.schedule is not null from public.settings s where s.user_id = c.id)
      from public.profiles c
      cross join generate_series(p_from, p_from + least(greatest(p_days, 1), 42) - 1, interval '1 day') d
     where c.restaurant_id = public.current_resto() and public.is_worker(c.id)
     order by c.prenom, d;
end;
$$;

create or replace function public.transfer_send(p_task uuid, p_date date, p_to uuid[], p_target_date date, p_target_team text, p_message text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_group uuid := gen_random_uuid();
  v_msg text := nullif(left(btrim(coalesce(p_message, '')), 140), '');
  v_ids uuid[];
  v_whole boolean;
  v_test boolean;
  v_timeout integer := public.cfg(public.current_resto(), 'transfer_timeout_min', 60);
  v_me_name text;
  r uuid;
begin
  if me is null or not public.can_act_on_task_date(p_task, p_date) then raise exception 'non autorisé' using errcode = '42501'; end if;
  if p_target_team not in ('jour', 'soir') then raise exception 'équipe invalide' using errcode = '22023'; end if;
  if p_target_date < p_date or p_target_date > p_date + 1 then raise exception 'date invalide' using errcode = '22023'; end if;
  if exists (select 1 from public.task_done where task_id = p_task and user_id = me and service_date = p_date) then
    raise exception 'tâche déjà faite' using errcode = '22023';
  end if;
  if exists (select 1 from public.task_transfers where task_id = p_task and from_user = me and service_date = p_date and status in ('pending', 'accepted')) then
    raise exception 'déjà transmise' using errcode = '22023';
  end if;
  select is_test into v_test from public.tasks where id = p_task;
  v_whole := p_to is null or cardinality(p_to) = 0;
  if v_whole then
    select array_agg(id) into v_ids from public.next_team_members(p_target_date, p_target_team) m where not v_test or m.id = public.test_user_id();
    if v_ids is null then raise exception 'personne dans la prochaine équipe' using errcode = 'P0001'; end if;
  else
    v_ids := array(select distinct x from unnest(p_to) x);
    if cardinality(v_ids) > 20 or exists (select 1 from unnest(v_ids) x where x = me or not public.is_worker(x)) then
      raise exception 'collègue invalide' using errcode = '22023';
    end if;
    if v_test and exists (select 1 from unnest(v_ids) x where x is distinct from public.test_user_id()) then
      raise exception 'tâche de test : seulement le compte de test' using errcode = '42501';
    end if;
  end if;
  select prenom into v_me_name from public.profiles where id = me;

  foreach r in array v_ids loop
    insert into public.task_transfers (group_id, task_id, service_date, target_date, target_team, from_user, to_user, whole_team, message, expires_at)
      values (v_group, p_task, p_date, p_target_date, p_target_team, me, r, v_whole, v_msg, now() + make_interval(mins => v_timeout));
    insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail, is_test) values (r, 'transfer', p_task, p_target_date, v_me_name, v_msg, v_test);
  end loop;

  insert into public.task_outcomes (task_id, user_id, service_date, status) values (p_task, me, p_date, 'handed')
    on conflict (task_id, user_id, service_date) do update set status = 'handed', reason = null, updated_at = now();
  update public.task_occurrences set status = 'dropped', reason = 'handed', updated_at = now()
   where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'taken', 'postponed');
  perform public.log_event(p_task, me, p_date, 'handed', me, v_msg);
  return jsonb_build_object('ok', true, 'count', cardinality(v_ids), 'whole_team', v_whole);
end;
$$;

create or replace function public.push_tick_data(p_secret text, p_dates date[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uids uuid[]; v_handover integer := public.get_handover();
begin
  perform public.push_assert(p_secret);
  select array_agg(distinct user_id) into uids from public.push_subscriptions;
  uids := coalesce(uids, '{}');
  return jsonb_build_object(
    'handover', v_handover,
    'subs', coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth_key', auth_key)) from public.push_subscriptions), '[]'::jsonb),
    'restaurants', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'handover', r.releve_min)) from public.restaurants r where r.actif), '[]'::jsonb),
    'settings', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', st.user_id, 'notify', st.notify, 'schedule', st.schedule, 'handover_min', public.handover_of(pr.restaurant_id), 'bilan_lead_min', st.bilan_lead_min,
               'restaurant_id', pr.restaurant_id,
               'role', pr.role, 'manager_notify', st.manager_notify,
               'plan_days', coalesce((select jsonb_object_agg(d.service_date::text, d.team) from public.planning_days d where d.user_id = st.user_id and d.service_date = any (p_dates) and d.restaurant_id = pr.restaurant_id), '{}'::jsonb)))
        from public.settings st join public.profiles pr on pr.id = st.user_id where st.user_id = any (uids)
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg((to_jsonb(t) - 'created_at') || jsonb_build_object('for_user', u.uid, 'shared', false))
        from unnest(uids) as u(uid)
        join public.profiles pr on pr.id = u.uid and pr.restaurant_id is not null and public.role_of(u.uid) in ('caissier', 'responsable')
        join public.tasks t on t.restaurant_id = pr.restaurant_id and not t.paused and not t.is_test and not t.archived and (t.target_user is null or t.target_user = u.uid)
    ), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(jsonb_build_object('task_id', d.task_id, 'service_date', d.service_date, 'user_id', d.user_id)) from public.task_done d where d.user_id = any (uids) and d.service_date = any (p_dates)), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'service_date', service_date, 'user_id', user_id)) from public.task_claims where service_date = any (p_dates)), '[]'::jsonb),
    'outcomes', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'service_date', service_date, 'user_id', user_id, 'status', status)) from public.task_outcomes where user_id = any (uids) and service_date = any (p_dates)), '[]'::jsonb),
    'transfers_in', coalesce((
      select jsonb_agg((to_jsonb(t) - 'created_at') || jsonb_build_object('for_user', x.to_user, 'target_date', x.target_date))
        from public.task_transfers x join public.tasks t on t.id = x.task_id
       where x.status = 'accepted' and not t.is_test and x.to_user = any (uids) and t.restaurant_id = public.resto_of(x.to_user) and x.target_date = any (p_dates)
    ), '[]'::jsonb)
  );
end;
$$;

-- ------------------------------------------- 9) bilans et résumés de fin d'équipe, par resto ---
-- Tâches NON FAITES d'une équipe pour une journée, dans UN resto.
create or replace function public.missed_summary_resto(p_date date, p_team text, p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_handover integer := public.handover_of(p_resto); v_from integer; v_to integer; v_letter text := case p_team when 'jour' then 'J' else 'S' end; r record; v_lines jsonb := '[]'::jsonb; v_total integer := 0;
begin
  v_from := case p_team when 'jour' then 630 else v_handover end;
  v_to := case p_team when 'jour' then v_handover else 1559 end;
  for r in
    select c.prenom, count(*)::int as n
      from public.tasks t
      join public.profiles c on c.restaurant_id = p_resto and public.role_of(c.id) in ('caissier', 'responsable') and public.plan_letter(c.id, p_date) = v_letter
      cross join lateral (select public.occ_status(c.id, t.id, p_date) ->> 'status' as st) s
     where t.restaurant_id = p_resto and not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
       and (t.no_time or public.time_key(t.at_time) between v_from and v_to)
       and s.st in ('todo', 'seen', 'postponed')
       and not exists (select 1 from public.task_claims k where k.task_id = t.id and k.service_date = p_date and k.user_id <> c.id)
     group by c.prenom order by c.prenom
  loop
    v_lines := v_lines || jsonb_build_object('prenom', r.prenom, 'count', r.n);
    v_total := v_total + r.n;
  end loop;
  return jsonb_build_object('total', v_total, 'lines', v_lines);
end;
$$;
-- (ancienne signature : le resto par défaut)
create or replace function public.missed_summary(p_date date, p_team text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.missed_summary_resto(p_date, p_team, (select id from public.restaurants where par_defaut limit 1));
$$;

-- Fin d'une équipe dans un resto (heure de ce resto) : Jour = relève, Soir = 2h du matin.
create or replace function public.team_end_at(p_resto uuid, p_date date, p_team text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select (p_date::timestamp + make_interval(mins => case when p_team = 'jour' then public.handover_of(p_resto) else 1560 end))
         at time zone coalesce((select fuseau from public.restaurants where id = p_resto), 'Europe/Paris');
$$;

-- Résumés de fin d'équipe pour les responsables : un par resto dont l'équipe vient de finir (dans les 15 min), une seule fois.
create or replace function public.push_manager_summaries(p_secret text, p_date date, p_team text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_sum jsonb; v_mgrs jsonb; v_out jsonb := '[]'::jsonb; v_end timestamptz;
begin
  perform public.push_assert(p_secret);
  for r in select id from public.restaurants where actif loop
    v_end := public.team_end_at(r.id, p_date, p_team);
    if now() < v_end or now() >= v_end + interval '15 minutes' then continue; end if;
    v_sum := public.missed_summary_resto(p_date, p_team, r.id);
    if (v_sum ->> 'total')::int = 0 then continue; end if;
    with ins as (
      insert into public.service_reports (user_id, service_date, team, remaining)
        select p.id, p_date, p_team, least((v_sum ->> 'total')::int, 32000) from public.profiles p
         where p.restaurant_id = r.id and public.role_of(p.id) = 'responsable' and public.manager_wants_notice(p.id)
      on conflict (user_id, service_date, team) do nothing returning user_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('user_id', i.user_id,
             'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = i.user_id))), '[]'::jsonb)
      into v_mgrs from ins i;
    if jsonb_array_length(v_mgrs) > 0 then v_out := v_out || jsonb_build_array(v_sum || jsonb_build_object('restaurant_id', r.id, 'managers', v_mgrs)); end if;
  end loop;
  return v_out;
end;
$$;
-- (ancienne signature, pour l'app pas encore mise à jour : le resto par défaut seulement)
create or replace function public.push_manager_summary(p_secret text, p_date date, p_team text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := (select id from public.restaurants where par_defaut limit 1); v_sum jsonb; v_mgrs jsonb;
begin
  perform public.push_assert(p_secret);
  v_sum := public.missed_summary_resto(p_date, p_team, v_resto);
  if (v_sum ->> 'total')::int = 0 then return jsonb_build_object('total', 0, 'lines', '[]'::jsonb, 'managers', '[]'::jsonb); end if;
  with ins as (
    insert into public.service_reports (user_id, service_date, team, remaining)
      select p.id, p_date, p_team, least((v_sum ->> 'total')::int, 32000) from public.profiles p
       where p.restaurant_id = v_resto and public.role_of(p.id) = 'responsable' and public.manager_wants_notice(p.id)
    on conflict (user_id, service_date, team) do nothing returning user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', i.user_id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = i.user_id))), '[]'::jsonb)
    into v_mgrs from ins i;
  return v_sum || jsonb_build_object('managers', v_mgrs);
end;
$$;

-- Bilan enregistré de chaque personne à la fin de SON équipe, avec les tâches de SON resto. p_resto : un seul resto
-- (le planificateur appelle resto par resto, à la fin de l'équipe de chacun) ; null = tous.
create or replace function public.push_close_services_resto(p_secret text, p_date date, p_team text, p_resto uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_handover integer;
  v_from integer; v_to integer; v_letter text; w record; c record; n integer := 0; k integer;
begin
  perform public.push_assert(p_secret);
  if p_team not in ('jour', 'soir') then raise exception 'équipe invalide' using errcode = '22023'; end if;
  v_letter := case p_team when 'jour' then 'J' else 'S' end;
  for w in select p.id, p.restaurant_id from public.profiles p
            where p.restaurant_id is not null and (p_resto is null or p.restaurant_id = p_resto)
              and public.role_of(p.id) in ('caissier', 'responsable') and public.plan_letter(p.id, p_date) = v_letter loop
    v_handover := public.handover_of(w.restaurant_id);
    v_from := case p_team when 'jour' then 630 else v_handover end;
    v_to := case p_team when 'jour' then v_handover else 1559 end;
    select count(*)::int as total,
           count(*) filter (where x.st = 'done')::int as done,
           count(*) filter (where x.st in ('todo', 'seen', 'postponed'))::int as missed,
           count(*) filter (where x.st = 'declined')::int as declined,
           count(*) filter (where x.st = 'handed')::int as handed,
           count(*) filter (where x.st = 'abandoned')::int as abandoned,
           coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'time', x.at_time) order by public.time_key(x.at_time)) filter (where x.st in ('todo', 'seen', 'postponed')), '[]'::jsonb) as missed_tasks
      into c
      from (
        select t.id, t.title, t.at_time, public.occ_status(w.id, t.id, p_date) ->> 'status' as st
          from public.tasks t
         where t.restaurant_id = w.restaurant_id and not t.archived and not t.is_test and public.receives_task(w.id, t.id, p_date)
           and (t.no_time or public.time_key(t.at_time) between v_from and v_to)
           and not exists (select 1 from public.task_claims k where k.task_id = t.id and k.service_date = p_date and k.user_id <> w.id)
      ) x;
    insert into public.service_closures (user_id, service_date, team, total, done, missed, declined, handed, abandoned, missed_tasks)
      values (w.id, p_date, p_team, c.total, c.done, c.missed, c.declined, c.handed, c.abandoned, c.missed_tasks)
      on conflict (user_id, service_date, team) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end;
$$;
-- (ancienne signature : tous les restos)
create or replace function public.push_close_services(p_secret text, p_date date, p_team text) returns integer
language sql security definer set search_path = '' as $$
  select public.push_close_services_resto(p_secret, p_date, p_team, null);
$$;

-- -------------------------------------------- 10) règles d'accès : toujours DANS mon resto ---
drop policy if exists tasks_insert_own on public.tasks;
drop policy if exists tasks_insert_assigned on public.tasks;
drop policy if exists tasks_insert_manager on public.tasks;
create policy tasks_insert_manager on public.tasks for insert to authenticated
  with check (public.is_manager() and user_id = auth.uid() and assigned_by is null and restaurant_id = public.current_resto());
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto()) with check (public.is_manager() and restaurant_id = public.current_resto());
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto());
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (
    restaurant_id = public.current_resto()
    and (
      public.is_manager()
      or (
        (public.sees_task(id) or public.is_shared_with_me(id) or public.is_transferred_to_me(id))
        and not archived
        and (not is_test or user_id = auth.uid() or public.is_test_viewer())
      )
    )
  );

drop policy if exists task_done_own on public.task_done;
create policy task_done_own on public.task_done for all to authenticated
  using (user_id = auth.uid() and restaurant_id = public.current_resto())
  with check (user_id = auth.uid() and public.can_act_on_task_date(task_id, service_date));

drop policy if exists task_shares_select on public.task_shares;
create policy task_shares_select on public.task_shares for select to authenticated
  using (restaurant_id = public.current_resto() and (recipient_id = auth.uid() or public.owns_task(task_id)));
drop policy if exists task_shares_respond on public.task_shares;
create policy task_shares_respond on public.task_shares for update to authenticated
  using (recipient_id = auth.uid() and restaurant_id = public.current_resto()) with check (recipient_id = auth.uid());

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (public.is_manager() and restaurant_id = public.current_resto() and public.is_cashier(id)));

drop policy if exists planning_days_select on public.planning_days;
create policy planning_days_select on public.planning_days for select to authenticated
  using ((user_id = auth.uid() or public.is_manager()) and restaurant_id = public.current_resto());
drop policy if exists planning_days_insert on public.planning_days;
create policy planning_days_insert on public.planning_days for insert to authenticated
  with check (user_id = auth.uid() and service_date >= public.current_service_date() and not frozen and restaurant_id = public.current_resto());
drop policy if exists planning_days_update on public.planning_days;
create policy planning_days_update on public.planning_days for update to authenticated
  using (user_id = auth.uid() and service_date >= public.current_service_date() and restaurant_id = public.current_resto())
  with check (user_id = auth.uid() and service_date >= public.current_service_date() and not frozen);
drop policy if exists planning_days_delete on public.planning_days;
create policy planning_days_delete on public.planning_days for delete to authenticated
  using (user_id = auth.uid() and service_date >= public.current_service_date() and restaurant_id = public.current_resto());

drop policy if exists service_closures_select on public.service_closures;
create policy service_closures_select on public.service_closures for select to authenticated
  using ((user_id = auth.uid() or public.is_manager()) and restaurant_id = public.current_resto());

drop policy if exists missions_select on public.missions;
create policy missions_select on public.missions for select to authenticated
  using (
    restaurant_id = public.current_resto()
    and (
      public.is_manager()
      or (
        not is_test
        and case team
              when 'jour' then public.plan_has(auth.uid(), 'J')
              when 'soir' then public.plan_has(auth.uid(), 'S')
              else public.plan_has(auth.uid(), 'J') or public.plan_has(auth.uid(), 'S')
            end
      )
    )
  );
drop policy if exists missions_insert on public.missions;
create policy missions_insert on public.missions for insert to authenticated
  with check (public.is_manager() and user_id = auth.uid() and restaurant_id = public.current_resto());
drop policy if exists missions_update on public.missions;
create policy missions_update on public.missions for update to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto()) with check (public.is_manager() and restaurant_id = public.current_resto());
drop policy if exists missions_delete on public.missions;
create policy missions_delete on public.missions for delete to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto());

-- ------------------------------------------------------------------------ 11) droits ---
revoke all on function public.resto_of(uuid), public.current_resto(), public.role_of(uuid), public.same_resto(uuid), public.task_resto(uuid),
  public.task_in_my_resto(uuid), public.is_platform_admin(), public.default_resto(), public.cfg(uuid, text, integer), public.handover_of(uuid), public.team_end_at(uuid, date, text) from public, anon;
grant execute on function public.resto_of(uuid), public.current_resto(), public.role_of(uuid), public.same_resto(uuid), public.task_resto(uuid),
  public.task_in_my_resto(uuid), public.is_platform_admin(), public.default_resto(), public.cfg(uuid, text, integer), public.handover_of(uuid), public.team_end_at(uuid, date, text) to authenticated;
revoke all on function public.followups_run_resto(interval, integer, boolean, uuid), public.notices_run_resto(boolean, uuid),
  public.missed_summary_resto(date, text, uuid), public.missed_summary(date, text) from public, anon, authenticated;
revoke all on function public.push_manager_summaries(text, date, text), public.push_close_services_resto(text, date, text, uuid) from public;
grant execute on function public.push_manager_summaries(text, date, text), public.push_close_services_resto(text, date, text, uuid) to anon, authenticated;
revoke all on function public.sync_profile_from_member(), public.sync_member_from_profile(), public.profile_resto_guard(), public.set_resto_current(),
  public.set_resto_from_task(), public.set_resto_from_user(), public.set_resto_outbox(), public.set_resto_anomaly(), public.set_resto_from_mission(),
  public.keep_resto() from public, anon, authenticated;
