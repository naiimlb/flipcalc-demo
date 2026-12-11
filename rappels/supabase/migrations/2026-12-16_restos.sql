-- =============================================================================
--  SUPER ADMIN, ÉTAPE 13 : gérer les restos (créer, suspendre, supprimer vers la corbeille, restaurer, purger)
--  - un resto suspendu ou à la corbeille est « éteint » : ses membres ne voient plus rien et ne reçoivent plus de rappels ;
--  - #hb (resto par défaut) ne peut jamais être supprimé ni purgé ;
--  - rien n'est détruit sans passer par la corbeille, puis une purge où l'on recopie le nom du resto ;
--  - chaque action est au journal du super admin ; toute écriture du super admin dans un resto aussi (colonnes seulement, jamais les valeurs).
--  Rejouable sans danger.
-- =============================================================================

-- ------------------------------------------------------------------------------ état d'un resto ---
alter table public.restaurants add column if not exists suspendu_le timestamptz;
alter table public.restaurants add column if not exists supprime_le timestamptz;

-- Un resto supprimé ou suspendu est toujours inactif ; le resto par défaut (#hb) ne va jamais à la corbeille.
create or replace function public.restaurants_etat() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.supprime_le is not null then
    if new.par_defaut then raise exception 'le resto par défaut ne peut pas être supprimé' using errcode = '42501'; end if;
    new.actif := false;
  end if;
  if new.suspendu_le is not null then new.actif := false; end if;
  return new;
end;
$$;
drop trigger if exists restaurants_etat on public.restaurants;
create trigger restaurants_etat before insert or update on public.restaurants
  for each row execute function public.restaurants_etat();

create or replace function public.restaurants_pas_hb() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.par_defaut then raise exception 'le resto par défaut ne peut pas être supprimé' using errcode = '42501'; end if;
  return old;
end;
$$;
drop trigger if exists restaurants_pas_hb on public.restaurants;
create trigger restaurants_pas_hb before delete on public.restaurants
  for each row execute function public.restaurants_pas_hb();

-- ------------------------------------------- un resto éteint ne donne plus aucun accès à ses membres ---
create or replace function public.resto_of(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.restaurant_id from public.profiles p
   where p.id = p_user
     and exists (select 1 from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
                  where m.user_id = p.id and m.restaurant_id = p.restaurant_id and m.actif);
$$;
create or replace function public.role_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.membres m
    join public.profiles p on p.id = m.user_id and p.restaurant_id = m.restaurant_id
    join public.restaurants r on r.id = m.restaurant_id and r.actif
   where m.user_id = p_user and m.actif;
$$;
create or replace function public.can_manage_resto(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_resto is not null and (
    public.is_platform_admin()
    or exists (select 1 from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
                where m.restaurant_id = p_resto and m.user_id = auth.uid() and m.actif and m.role = 'responsable')
  );
$$;

-- Ce que voit un membre dont le resto est éteint : « ton resto est suspendu » plutôt qu'un écran vide.
create or replace function public.resto_statut() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('statut', case when r.supprime_le is not null then 'supprime' when r.actif then 'ok' else 'suspendu' end, 'nom', r.nom)
      from public.profiles p
      join public.membres m on m.user_id = p.id and m.restaurant_id = p.restaurant_id and m.actif
      join public.restaurants r on r.id = p.restaurant_id
     where p.id = auth.uid()
  ), jsonb_build_object('statut', 'aucun'));
$$;

-- ----------------------------------------------------------- trace des écritures du super admin ---
-- Toute écriture faite par le super admin dans un resto, ses réglages, ses codes d'invitation ou son équipe est journalisée
-- (table, opération, colonnes touchées : jamais les valeurs). Les fonctions super_* se journalisent elles-mêmes (hb.sans_audit).
create or replace function public.super_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_resto uuid; v_cols text[];
begin
  if coalesce(current_setting('hb.sans_audit', true), '') = '1' or not public.is_super_admin() then return null; end if;
  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_resto := case when tg_table_name = 'restaurants' then (coalesce(v_new, v_old) ->> 'id')::uuid else (coalesce(v_new, v_old) ->> 'restaurant_id')::uuid end;
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_cols from jsonb_object_keys(v_new) k
     where k <> 'updated_at' and (v_old -> k) is distinct from (v_new -> k);
    if v_cols is null then return null; end if;
  end if;
  insert into public.super_journal (acteur, action, restaurant_id, details)
  values (auth.uid(), 'ecriture', v_resto, jsonb_build_object('table', tg_table_name, 'operation', lower(tg_op), 'colonnes', to_jsonb(v_cols)));
  return null;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['restaurants', 'restaurant_config', 'invitations', 'membres'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_super_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.super_audit()', t || '_super_audit', t);
  end loop;
end $$;

-- Le planificateur ne lit plus les missions d'un resto suspendu ou à la corbeille : plus aucun rappel.
create or replace function public.push_missions(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  delete from public.mission_sends where sent_at < now() - interval '4 days';
  return coalesce((select jsonb_agg(to_jsonb(m)) from public.missions m
                    where not m.paused and not m.is_test and exists (select 1 from public.restaurants r where r.id = m.restaurant_id and r.actif)), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------- adresses réservées (+ « super ») ---
create or replace function public.admin_resto_create(p_nom text, p_slug text, p_sigle text, p_couleur text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nom text := btrim(coalesce(p_nom, '')); v_slug text := lower(btrim(coalesce(p_slug, ''))); v_sigle text := btrim(coalesce(p_sigle, '')); v_id uuid; v_inv jsonb;
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  if length(v_nom) not between 1 and 60 then raise exception 'nom : 1 à 60 caractères' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,40}$' then raise exception 'adresse : 2 à 40 lettres minuscules, chiffres ou tirets' using errcode = '22023'; end if;
  if v_slug in ('admin', 'api', 'super') then raise exception 'adresse réservée' using errcode = '22023'; end if;
  if length(v_sigle) not between 1 and 6 then raise exception 'sigle : 1 à 6 caractères' using errcode = '22023'; end if;
  if p_couleur is not null and p_couleur !~ '^#[0-9a-fA-F]{6}$' then raise exception 'couleur invalide (#rrggbb)' using errcode = '22023'; end if;
  if exists (select 1 from public.restaurants where slug = v_slug) then raise exception 'adresse déjà prise' using errcode = '22023'; end if;
  insert into public.restaurants (slug, nom, sigle, couleurs, inscription_libre)
    values (v_slug, v_nom, v_sigle, case when p_couleur is null then '{}'::jsonb else jsonb_build_object('primary', lower(p_couleur)) end, false)
    returning id into v_id;
  v_inv := public.admin_invite_responsable(v_id);
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'code', v_inv ->> 'code', 'expires_at', v_inv ->> 'expires_at');
end;
$$;

-- ----------------------------------------------------------------------- les actions du super admin ---
create or replace function public.super_restos_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs,
      'actif', r.actif, 'par_defaut', r.par_defaut, 'created_at', r.created_at, 'suspendu_le', r.suspendu_le, 'supprime_le', r.supprime_le,
      'statut', case when r.supprime_le is not null then 'corbeille' when r.actif then 'actif' else 'suspendu' end,
      'jours_corbeille', case when r.supprime_le is not null then floor(extract(epoch from now() - r.supprime_le) / 86400)::int end,
      'nb_membres', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif),
      'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif and m.role = 'responsable'))
      order by r.supprime_le is not null, r.created_at) from public.restaurants r), '[]'::jsonb);
end;
$$;

create or replace function public.super_resto_creer(p_nom text, p_slug text, p_sigle text, p_couleur text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.super_assert();
  perform set_config('hb.sans_audit', '1', true);
  v := public.admin_resto_create(p_nom, p_slug, p_sigle, p_couleur);
  perform public.super_log('resto_cree', (v ->> 'id')::uuid, jsonb_build_object('slug', v ->> 'slug', 'nom', btrim(p_nom)));
  perform set_config('hb.sans_audit', '', true);
  return v;
end;
$$;

create or replace function public.super_resto_suspendre(p_resto uuid, p_suspendre boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.supprime_le is not null then raise exception 'ce resto est à la corbeille : restaure-le d''abord' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  if p_suspendre then
    update public.restaurants set suspendu_le = coalesce(suspendu_le, now()), actif = false where id = p_resto;
  else
    update public.restaurants set suspendu_le = null, actif = true where id = p_resto;
  end if;
  perform public.super_log(case when p_suspendre then 'resto_suspendu' else 'resto_reactive' end, p_resto, jsonb_build_object('nom', r.nom));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

create or replace function public.super_resto_supprimer(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.par_defaut then raise exception 'le resto par défaut ne peut pas être supprimé' using errcode = '42501'; end if;
  if r.supprime_le is not null then raise exception 'déjà à la corbeille' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  update public.restaurants set supprime_le = now(), actif = false where id = p_resto;
  perform public.super_log('resto_supprime', p_resto, jsonb_build_object('nom', r.nom, 'slug', r.slug));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

create or replace function public.super_resto_restaurer(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.supprime_le is null then raise exception 'ce resto n''est pas à la corbeille' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  update public.restaurants set supprime_le = null, suspendu_le = null, actif = true where id = p_resto;
  perform public.super_log('resto_restaure', p_resto, jsonb_build_object('nom', r.nom));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

-- Purge définitive : seulement depuis la corbeille, en recopiant le nom exact. Les comptes des personnes restent (ils n'ont plus de resto).
create or replace function public.super_resto_purger(p_resto uuid, p_confirmation text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants; v_membres integer; v_taches integer;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.par_defaut then raise exception 'le resto par défaut ne peut pas être supprimé' using errcode = '42501'; end if;
  if r.supprime_le is null then raise exception 'mets-le d''abord à la corbeille' using errcode = '22023'; end if;
  if p_confirmation is null or p_confirmation <> r.nom then raise exception 'recopie exactement le nom du resto pour confirmer' using errcode = '22023'; end if;
  select count(*) into v_membres from public.membres where restaurant_id = p_resto;
  select count(*) into v_taches from public.tasks where restaurant_id = p_resto;
  perform set_config('hb.sans_audit', '1', true);
  perform public.super_log('resto_purge', p_resto, jsonb_build_object('nom', r.nom, 'slug', r.slug, 'membres', v_membres, 'taches', v_taches));
  delete from public.restaurants where id = p_resto;
  perform set_config('hb.sans_audit', '', true);
end;
$$;

-- ------------------------------------------------------------------------------ droits ---
revoke all on function public.restaurants_etat(), public.restaurants_pas_hb(), public.super_audit(), public.resto_statut(),
  public.super_restos_list(), public.super_resto_creer(text, text, text, text), public.super_resto_suspendre(uuid, boolean),
  public.super_resto_supprimer(uuid), public.super_resto_restaurer(uuid), public.super_resto_purger(uuid, text) from public, anon, authenticated;
grant execute on function public.resto_statut(), public.super_restos_list(), public.super_resto_creer(text, text, text, text),
  public.super_resto_suspendre(uuid, boolean), public.super_resto_supprimer(uuid), public.super_resto_restaurer(uuid),
  public.super_resto_purger(uuid, text) to authenticated;
