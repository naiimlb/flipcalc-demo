-- =============================================================================
--  ÉCRAN ADMIN (étape 8) : le responsable règle SON resto (identité, logo, couleur, horaires, règles, catégories) ;
--  l'administrateur de la plateforme crée les restos et peut régler n'importe lequel (sans jamais voir leurs données).
--  Tout passe par des fonctions qui vérifient le droit sur CE resto : la base refuse le reste.
-- =============================================================================

-- Qui peut régler ce resto : l'administrateur de la plateforme, ou un responsable actif de CE resto.
create or replace function public.can_manage_resto(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_resto is not null and (
    public.is_platform_admin()
    or exists (select 1 from public.membres m where m.restaurant_id = p_resto and m.user_id = auth.uid() and m.actif and m.role = 'responsable')
  );
$$;

create or replace function public.admin_assert(p_resto uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_resto(p_resto) then raise exception 'réservé au responsable de ce resto' using errcode = '42501'; end if;
end;
$$;

-- ------------------------------------------------------------------------------ lire la fiche complète ---
create or replace function public.resto_fiche(p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.admin_assert(p_resto);
  select * into r from public.restaurants where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  return jsonb_build_object(
    'id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs,
    'fuseau', r.fuseau, 'ouverture_min', r.ouverture_min, 'fin_service_min', r.fin_service_min, 'prep_min', r.prep_min, 'releve_min', r.releve_min,
    'categories', to_jsonb(r.categories), 'inscription_libre', r.inscription_libre, 'actif', r.actif, 'par_defaut', r.par_defaut,
    'rules', jsonb_build_object(
      'relance_delay_min', public.cfg(p_resto, 'relance_delay_min', 5),
      'relance_max', public.cfg(p_resto, 'relance_max', 6),
      'transfer_timeout_min', public.cfg(p_resto, 'transfer_timeout_min', 60),
      'bilan_reminder_min', public.cfg(p_resto, 'bilan_reminder_min', 10)),
    'nb_membres', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif),
    'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif and m.role = 'responsable'),
    'taches_par_categorie', coalesce((select jsonb_object_agg(c.category, c.n) from (select category, count(*) as n from public.tasks where restaurant_id = p_resto and not archived group by category) c), '{}'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------------- identité : nom, sigle, logo, couleur ---
create or replace function public.resto_update_identity(p_resto uuid, p_nom text, p_sigle text, p_logo_url text, p_couleur text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants; v_nom text := btrim(coalesce(p_nom, '')); v_sigle text := btrim(coalesce(p_sigle, '')); v_logo text := nullif(btrim(coalesce(p_logo_url, '')), ''); v_couleurs jsonb;
begin
  perform public.admin_assert(p_resto);
  if length(v_nom) not between 1 and 60 then raise exception 'nom : 1 à 60 caractères' using errcode = '22023'; end if;
  if length(v_sigle) not between 1 and 6 then raise exception 'sigle : 1 à 6 caractères' using errcode = '22023'; end if;
  -- le logo vient forcément du dossier de CE resto dans le stockage de l'app (jamais une adresse libre)
  if v_logo is not null and v_logo !~ ('^https://[^/]+/storage/v1/object/public/logos/' || p_resto::text || '/[A-Za-z0-9._-]{1,80}$') then
    raise exception 'logo invalide' using errcode = '22023';
  end if;
  if p_couleur is not null and p_couleur !~ '^#[0-9a-fA-F]{6}$' then raise exception 'couleur invalide (#rrggbb)' using errcode = '22023'; end if;
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  v_couleurs := r.couleurs;
  -- nouvelle couleur principale : les autres teintes se recalculent à partir d'elle
  if p_couleur is not null and lower(p_couleur) is distinct from lower(coalesce(r.couleurs ->> 'primary', '')) then
    v_couleurs := jsonb_build_object('primary', lower(p_couleur));
  end if;
  update public.restaurants set nom = v_nom, sigle = v_sigle, logo_url = v_logo, couleurs = v_couleurs, updated_at = now() where id = p_resto;
end;
$$;

-- ------------------------------------------------------------------------------------------ horaires ---
create or replace function public.resto_update_hours(p_resto uuid, p_fuseau text, p_ouverture integer, p_fin integer, p_prep integer, p_releve integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_assert(p_resto);
  if p_ouverture is null or p_fin is null or p_prep is null or p_releve is null
     or p_ouverture not between 0 and 1439 or p_fin not between 0 and 1439 or p_prep not between 0 and 1439 or p_releve not between 0 and 1439 then
    raise exception 'heure invalide' using errcode = '22023';
  end if;
  -- (la fiche elle-même refuse les horaires incohérents : service de moins d'1 h, relève hors service…)
  update public.restaurants set fuseau = coalesce(p_fuseau, fuseau), ouverture_min = p_ouverture, fin_service_min = p_fin, prep_min = p_prep, releve_min = p_releve, updated_at = now()
   where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
end;
$$;

-- ---------------------------------------------------------------------------- règles (seuils d'alerte) ---
create or replace function public.resto_set_rules(p_resto uuid, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v integer; lim integer[];
begin
  perform public.admin_assert(p_resto);
  if jsonb_typeof(coalesce(p_rules, 'null'::jsonb)) <> 'object' then raise exception 'règles invalides' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_rules) loop
    lim := case k when 'relance_delay_min' then array[1, 120] when 'relance_max' then array[0, 20]
                  when 'transfer_timeout_min' then array[5, 720] when 'bilan_reminder_min' then array[1, 120] end;
    if lim is null then raise exception 'règle inconnue : %', k using errcode = '22023'; end if;
    if jsonb_typeof(p_rules -> k) <> 'number' or (p_rules ->> k) !~ '^[0-9]{1,4}$' then raise exception 'valeur invalide pour %', k using errcode = '22023'; end if;
    v := (p_rules ->> k)::integer;
    if v not between lim[1] and lim[2] then raise exception '% : entre % et %', k, lim[1], lim[2] using errcode = '22023'; end if;
    insert into public.restaurant_config (restaurant_id, key, value) values (p_resto, k, v)
      on conflict (restaurant_id, key) do update set value = excluded.value;
  end loop;
end;
$$;

-- ------------------------------------------------------------------------------------------ catégories ---
-- p_renames : { "ancien nom": "nouveau nom" } — les tâches du resto suivent. Une catégorie encore utilisée ne peut pas être retirée.
create or replace function public.resto_set_categories(p_resto uuid, p_cats text[], p_renames jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants; v_old text[]; v_new text[]; c text; n integer; k text;
begin
  perform public.admin_assert(p_resto);
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  v_old := r.categories;
  -- la fiche nettoie la liste (vides, doublons, « Autre » en dernier) ; on la lit après coup
  update public.restaurants set categories = coalesce(p_cats, '{}'::text[]), updated_at = now() where id = p_resto returning categories into v_new;
  if jsonb_typeof(coalesce(p_renames, '{}'::jsonb)) = 'object' then
    for k in select jsonb_object_keys(p_renames) loop
      c := left(btrim(p_renames ->> k), 24);
      if c = any (v_new) and k = any (v_old) and k <> c then update public.tasks set category = c where restaurant_id = p_resto and category = k; end if;
    end loop;
  end if;
  foreach c in array v_old loop
    if c = any (v_new) then continue; end if;
    select count(*) into n from public.tasks where restaurant_id = p_resto and category = c and not archived;
    if n > 0 then raise exception '% tâche(s) utilisent encore « % » : change leur catégorie d''abord', n, c using errcode = '22023'; end if;
  end loop;
end;
$$;

-- --------------------------------------------------------------------- plateforme : liste et création ---
create or replace function public.admin_restos_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'couleurs', r.couleurs, 'actif', r.actif, 'par_defaut', r.par_defaut, 'created_at', r.created_at,
           'nb_membres', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif),
           'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif and m.role = 'responsable')) order by r.created_at) from public.restaurants r), '[]'::jsonb);
end;
$$;

create or replace function public.admin_invite_responsable(p_resto uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_exp timestamptz := now() + interval '30 days';
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  if not exists (select 1 from public.restaurants where id = p_resto) then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if (select count(*) from public.invitations where restaurant_id = p_resto and created_at > now() - interval '1 day') >= 50 then
    raise exception 'trop de codes aujourd''hui' using errcode = '22023';
  end if;
  v_code := public.new_invitation_code();
  insert into public.invitations (restaurant_id, code, role, created_by, expires_at, max_uses) values (p_resto, v_code, 'responsable', auth.uid(), v_exp, 1);
  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end;
$$;

create or replace function public.admin_resto_create(p_nom text, p_slug text, p_sigle text, p_couleur text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nom text := btrim(coalesce(p_nom, '')); v_slug text := lower(btrim(coalesce(p_slug, ''))); v_sigle text := btrim(coalesce(p_sigle, '')); v_id uuid; v_inv jsonb;
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  if length(v_nom) not between 1 and 60 then raise exception 'nom : 1 à 60 caractères' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,40}$' then raise exception 'adresse : 2 à 40 lettres minuscules, chiffres ou tirets' using errcode = '22023'; end if;
  if v_slug in ('admin', 'api') then raise exception 'adresse réservée' using errcode = '22023'; end if;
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

revoke all on function public.can_manage_resto(uuid), public.admin_assert(uuid), public.resto_fiche(uuid), public.resto_update_identity(uuid, text, text, text, text),
  public.resto_update_hours(uuid, text, integer, integer, integer, integer), public.resto_set_rules(uuid, jsonb), public.resto_set_categories(uuid, text[], jsonb),
  public.admin_restos_list(), public.admin_invite_responsable(uuid), public.admin_resto_create(text, text, text, text) from public, anon;
grant execute on function public.can_manage_resto(uuid), public.resto_fiche(uuid), public.resto_update_identity(uuid, text, text, text, text),
  public.resto_update_hours(uuid, text, integer, integer, integer, integer), public.resto_set_rules(uuid, jsonb), public.resto_set_categories(uuid, text[], jsonb),
  public.admin_restos_list(), public.admin_invite_responsable(uuid), public.admin_resto_create(text, text, text, text) to authenticated;

-- ------------------------------------------------------------------------------- stockage des logos ---
-- Dossier public « logos », un sous-dossier par resto (« <id du resto>/logo-….png »). Images seulement, 1 Mo au plus ;
-- seuls les responsables de CE resto (et l'administrateur) peuvent y écrire. (Absent des bases de test : rien à faire alors.)
do $$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('logos', 'logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
      on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];
    execute 'drop policy if exists logos_manage_select on storage.objects';
    execute 'drop policy if exists logos_manage_insert on storage.objects';
    execute 'drop policy if exists logos_manage_update on storage.objects';
    execute 'drop policy if exists logos_manage_delete on storage.objects';
    execute $p$create policy logos_manage_select on storage.objects for select to authenticated
      using (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
    execute $p$create policy logos_manage_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
    execute $p$create policy logos_manage_update on storage.objects for update to authenticated
      using (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
    execute $p$create policy logos_manage_delete on storage.objects for delete to authenticated
      using (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
  end if;
end $$;
