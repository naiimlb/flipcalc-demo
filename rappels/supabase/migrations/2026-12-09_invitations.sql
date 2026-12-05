-- Arrivée des employés : codes d'invitation par resto, rôles et accès depuis l'app.
-- À coller dans Supabase (SQL Editor) puis « Run ». Rejouable sans risque. Ne supprime AUCUNE donnée.

-- =============================================================================
--  ARRIVÉE DES EMPLOYÉS (étape 4) : codes d'invitation par resto, rôles et accès gérés depuis l'app
--  · le responsable crée un code (ou un lien) pour SON resto, avec le rôle donné (caissier / responsable)
--  · un nouveau compte qui saisit ce code rejoint ce resto ; un compte existant peut aussi rejoindre un autre resto
--  · le responsable change les rôles et retire / réintègre un membre depuis l'app : plus de SQL à la main
--  · « inscription libre » (par resto) : sans code, un nouveau compte rejoint le resto par défaut — activé pour #hb pour
--    ne rien changer aujourd'hui ; le responsable peut le couper dans l'app (recommandé une fois les codes distribués)
-- =============================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'restaurants' and column_name = 'inscription_libre') then
    alter table public.restaurants add column inscription_libre boolean not null default false;
    update public.restaurants set inscription_libre = true where par_defaut;   -- #hb : comme avant (à couper dans l'app)
  end if;
end $$;

create table if not exists public.invitations (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  code          text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  role          text not null default 'caissier' check (role in ('caissier', 'responsable')),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  max_uses      smallint not null default 1 check (max_uses between 1 and 50),
  uses          smallint not null default 0 check (uses >= 0),
  revoked       boolean not null default false
);
create index if not exists invitations_resto_idx on public.invitations (restaurant_id, created_at desc);
alter table public.invitations enable row level security;
revoke all on public.invitations from public, anon, authenticated;   -- uniquement par les fonctions ci-dessous

-- « hb4k-7qxm », « HB4K 7QXM » → « HB4K7QXM »
create or replace function public.normalize_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- 8 caractères sans ambiguïté (ni 0/O, ni 1/I/L) : environ 850 milliards de possibilités.
create or replace function public.new_invitation_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea; v_code text;
begin
  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex') || decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_abc, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.invitations where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- Un code est-il valable ? (écran d'inscription, sans compte) : seulement le nom du resto et le rôle, rien d'autre.
create or replace function public.invitation_check(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('ok', true, 'resto', r.nom, 'sigle', r.sigle, 'role', i.role)
       from public.invitations i join public.restaurants r on r.id = i.restaurant_id and r.actif
      where i.code = public.normalize_code(p_code) and not i.revoked and i.expires_at > now() and i.uses < i.max_uses),
    jsonb_build_object('ok', false));
$$;

-- Utilise un code pour une personne : elle devient membre du resto (avec le rôle du code) et ce resto devient son resto actif.
create or replace function public.consume_invitation(p_user uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i record; v_nom text;
begin
  select * into i from public.invitations where code = public.normalize_code(p_code) for update;
  if not found or i.revoked or i.expires_at <= now() or i.uses >= i.max_uses
     or not exists (select 1 from public.restaurants where id = i.restaurant_id and actif) then
    return jsonb_build_object('ok', false, 'reason', 'invalide');
  end if;
  select nom into v_nom from public.restaurants where id = i.restaurant_id;
  if exists (select 1 from public.membres where restaurant_id = i.restaurant_id and user_id = p_user and actif) then
    update public.profiles set restaurant_id = i.restaurant_id where id = p_user and restaurant_id is distinct from i.restaurant_id;
    return jsonb_build_object('ok', true, 'resto', v_nom, 'deja_membre', true);   -- le code n'est pas consommé
  end if;
  insert into public.membres (restaurant_id, user_id, role) values (i.restaurant_id, p_user, i.role)
    on conflict (restaurant_id, user_id) do update set actif = true, role = excluded.role;
  update public.invitations set uses = uses + 1 where id = i.id;
  update public.profiles set restaurant_id = i.restaurant_id where id = p_user and restaurant_id is distinct from i.restaurant_id;
  return jsonb_build_object('ok', true, 'resto', v_nom, 'role', i.role);
end;
$$;

-- Nouveau compte : avec un code valable, il rejoint ce resto ; sinon, le resto par défaut s'il accepte l'inscription libre ;
-- sinon aucun resto (l'app lui demandera un code).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_code text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'code', '')), ''); v_joined boolean := false; v_resto uuid;
begin
  insert into public.profiles (id, email, prenom)
  values (new.id, coalesce(new.email, ''), left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'prenom'), ''), 'Caissier'), 30));
  insert into public.settings (user_id) values (new.id);
  if v_code is not null then
    v_joined := coalesce((public.consume_invitation(new.id, v_code) ->> 'ok')::boolean, false);
  end if;
  if not v_joined then
    v_resto := (select id from public.restaurants where par_defaut and actif and inscription_libre limit 1);
    if v_resto is not null then
      insert into public.membres (restaurant_id, user_id, role) values (v_resto, new.id, 'caissier') on conflict do nothing;
    end if;
  end if;
  return new;
end;
$$;

-- Rejoindre un resto avec un code (compte déjà créé : nouvel employé sans resto, ou 2e resto).
create or replace function public.join_with_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  return public.consume_invitation(auth.uid(), p_code);
end;
$$;

-- Mes restos (membre actif) et lequel est actif ; changer de resto actif.
create or replace function public.my_restaurants() returns table (id uuid, nom text, sigle text, role text, courant boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.nom, r.sigle, m.role, r.id = (select restaurant_id from public.profiles where id = auth.uid())
    from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
   where m.user_id = auth.uid() and m.actif
   order by r.nom;
$$;
create or replace function public.switch_resto(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
                                        where m.user_id = auth.uid() and m.restaurant_id = p_resto and m.actif) then
    raise exception 'pas membre de ce resto' using errcode = '42501';
  end if;
  update public.profiles set restaurant_id = p_resto where id = auth.uid();
end;
$$;

-- ----------------------------------------------------------- le responsable, dans SON resto ---
create or replace function public.invitation_create(p_role text default 'caissier', p_days integer default 7, p_max_uses integer default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_id uuid; v_exp timestamptz;
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_role not in ('caissier', 'responsable') then raise exception 'rôle invalide' using errcode = '22023'; end if;
  if p_days is null or p_days not between 1 and 30 then raise exception 'durée invalide (1 à 30 jours)' using errcode = '22023'; end if;
  if p_max_uses is null or p_max_uses not between 1 and 50 then raise exception 'nombre d''utilisations invalide (1 à 50)' using errcode = '22023'; end if;
  if (select count(*) from public.invitations where restaurant_id = public.current_resto() and created_at > now() - interval '1 day') >= 50 then
    raise exception 'trop de codes aujourd''hui' using errcode = '22023';
  end if;
  v_code := public.new_invitation_code();
  v_exp := now() + make_interval(days => p_days);
  insert into public.invitations (restaurant_id, code, role, created_by, expires_at, max_uses)
    values (public.current_resto(), v_code, p_role, auth.uid(), v_exp, p_max_uses) returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', v_code, 'role', p_role, 'expires_at', v_exp, 'max_uses', p_max_uses);
end;
$$;

create or replace function public.invitation_list() returns table (id uuid, code text, role text, created_at timestamptz, expires_at timestamptz, max_uses smallint, uses smallint, revoked boolean, created_by text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.code, i.role, i.created_at, i.expires_at, i.max_uses, i.uses, i.revoked, p.prenom
    from public.invitations i left join public.profiles p on p.id = i.created_by
   where public.is_manager() and i.restaurant_id = public.current_resto() and i.created_at > now() - interval '60 days'
   order by i.created_at desc limit 50;
$$;

create or replace function public.invitation_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  update public.invitations set revoked = true where id = p_id and restaurant_id = public.current_resto();
  if not found then raise exception 'code introuvable' using errcode = '42501'; end if;
end;
$$;

create or replace function public.members_list() returns table (user_id uuid, prenom text, email text, role text, actif boolean, created_at timestamptz, moi boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.prenom, p.email, m.role, m.actif, m.created_at, m.user_id = auth.uid()
    from public.membres m join public.profiles p on p.id = m.user_id
   where public.is_manager() and m.restaurant_id = public.current_resto()
   order by m.actif desc, m.role desc, p.prenom;
$$;

-- Changer le rôle d'un membre de MON resto (jamais le mien : pas de risque de se retirer l'accès).
create or replace function public.member_set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'pas sur ton propre compte' using errcode = '22023'; end if;
  if p_role not in ('caissier', 'responsable') then raise exception 'rôle invalide' using errcode = '22023'; end if;
  update public.membres set role = p_role where restaurant_id = public.current_resto() and user_id = p_user;
  if not found then raise exception 'pas membre de ton resto' using errcode = '42501'; end if;
end;
$$;

-- Retirer / réintégrer un membre de MON resto (rien n'est supprimé : son historique reste).
create or replace function public.member_set_active(p_user uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'pas sur ton propre compte' using errcode = '22023'; end if;
  update public.membres set actif = coalesce(p_actif, false) where restaurant_id = public.current_resto() and user_id = p_user;
  if not found then raise exception 'pas membre de ton resto' using errcode = '42501'; end if;
  -- réintégré et sans resto actif : ce resto redevient le sien
  if p_actif then update public.profiles set restaurant_id = public.current_resto() where id = p_user and restaurant_id is null; end if;
end;
$$;

create or replace function public.resto_set_inscription_libre(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  update public.restaurants set inscription_libre = coalesce(p_on, false), updated_at = now() where id = public.current_resto();
end;
$$;

revoke all on function public.normalize_code(text), public.new_invitation_code(), public.consume_invitation(uuid, text) from public, anon, authenticated;
revoke all on function public.invitation_check(text) from public;
grant execute on function public.invitation_check(text) to anon, authenticated;
revoke all on function public.join_with_code(text), public.my_restaurants(), public.switch_resto(uuid), public.invitation_create(text, integer, integer),
  public.invitation_list(), public.invitation_revoke(uuid), public.members_list(), public.member_set_role(uuid, text), public.member_set_active(uuid, boolean),
  public.resto_set_inscription_libre(boolean) from public, anon;
grant execute on function public.join_with_code(text), public.my_restaurants(), public.switch_resto(uuid), public.invitation_create(text, integer, integer),
  public.invitation_list(), public.invitation_revoke(uuid), public.members_list(), public.member_set_role(uuid, text), public.member_set_active(uuid, boolean),
  public.resto_set_inscription_libre(boolean) to authenticated;

