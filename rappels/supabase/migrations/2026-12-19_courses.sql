-- =============================================================================
--  MODULE COURSES (étape 1) : permissions et option du resto.
--  Courses = listes d'achats par magasin, mode magasin, compte rendu au responsable (étapes suivantes).
--  - Option du resto : restaurants.courses_actif (éteinte par défaut ; rien n'apparaît et la base refuse tout).
--  - Délégation : membres.courses_acces (faux par défaut). Le responsable la donne et la retire ; un employé ne peut ni se
--    l'accorder ni l'accorder à un autre (aucune écriture directe sur membres, tout passe par courses_acces_definir).
--  - Journal d'actions en ajout seul (courses_journal) : qui a fait quoi, quand.
--  Rejouable sans danger.
-- =============================================================================

alter table public.restaurants add column if not exists courses_actif boolean not null default false;
alter table public.membres add column if not exists courses_acces boolean not null default false;

-- Le module est-il allumé pour ce resto ?
create or replace function public.courses_on(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select courses_actif from public.restaurants where id = p_resto), false);
$$;

-- Puis-je utiliser Courses dans MON resto ? Module allumé ET (responsable OU membre actif avec accès).
create or replace function public.courses_peut() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    public.courses_on(public.current_resto())
    and (public.is_manager()
         or exists (select 1 from public.membres m
                     where m.user_id = auth.uid() and m.restaurant_id = public.current_resto() and m.actif and m.courses_acces)),
    false);
$$;

-- Journal d'actions (ajout seul).
create table if not exists public.courses_journal (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  acteur        uuid references auth.users (id) on delete set null,
  action        text not null check (length(action) between 1 and 60),
  cible         uuid,
  details       jsonb not null default '{}'::jsonb,
  at            timestamptz not null default now()
);
create index if not exists courses_journal_resto_idx on public.courses_journal (restaurant_id, at desc);
create or replace function public.courses_journal_immuable() returns trigger
language plpgsql as $$
begin
  raise exception 'journal en ajout seul' using errcode = '42501';
end;
$$;
drop trigger if exists courses_journal_fige on public.courses_journal;
create trigger courses_journal_fige before update or delete on public.courses_journal
  for each row execute function public.courses_journal_immuable();
drop trigger if exists courses_journal_fige_tout on public.courses_journal;
create trigger courses_journal_fige_tout before truncate on public.courses_journal
  for each statement execute function public.courses_journal_immuable();
alter table public.courses_journal enable row level security;
drop policy if exists courses_journal_select on public.courses_journal;
create policy courses_journal_select on public.courses_journal for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_on(restaurant_id) and public.is_manager());
revoke all on public.courses_journal from public, anon, authenticated;
grant select on public.courses_journal to authenticated;

-- Écrit au journal (usage interne : appelée par les fonctions du module, jamais par l'app).
create or replace function public.courses_log(p_resto uuid, p_action text, p_cible uuid, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.courses_journal (restaurant_id, acteur, action, cible, details) values (p_resto, auth.uid(), p_action, p_cible, coalesce(p_details, '{}'::jsonb));
$$;

-- Allumer / éteindre le module pour un resto (responsable de ce resto ou admin plateforme).
create or replace function public.resto_set_courses(p_resto uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_assert(p_resto);
  update public.restaurants set courses_actif = coalesce(p_actif, false), updated_at = now() where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  perform public.courses_log(p_resto, case when coalesce(p_actif, false) then 'module_allume' else 'module_eteint' end, null, '{}'::jsonb);
end;
$$;

-- Donner ou retirer l'accès Courses à un employé de MON resto (responsable seulement ; jamais pour soi-même).
create or replace function public.courses_acces_definir(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if v_resto is null or not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if not public.courses_on(v_resto) then raise exception 'module courses éteint' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'pas sur ton propre compte' using errcode = '22023'; end if;
  update public.membres set courses_acces = coalesce(p_on, false)
   where restaurant_id = v_resto and user_id = p_user and role = 'caissier';
  if not found then raise exception 'pas un employé de ton resto' using errcode = '42501'; end if;
  perform public.courses_log(v_resto, case when coalesce(p_on, false) then 'acces_donne' else 'acces_retire' end, p_user, '{}'::jsonb);
end;
$$;

-- Ce que l'app a besoin de savoir pour afficher ou cacher Courses (rien d'autre).
create or replace function public.courses_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('actif', public.courses_peut(), 'responsable', public.courses_peut() and public.is_manager());
$$;

-- Qui a l'accès Courses dans MON resto (responsable seulement). members_list() ne change pas : on évite de modifier sa signature.
create or replace function public.courses_acces_liste() returns table (user_id uuid, courses_acces boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.courses_acces
    from public.membres m
   where public.is_manager() and m.restaurant_id = public.current_resto();
$$;

-- La fiche complète (écran admin) donne aussi l'option Courses.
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
    'stock_actif', r.stock_actif, 'zones_stock', to_jsonb(r.zones_stock), 'courses_actif', r.courses_actif,
    'rules', jsonb_build_object(
      'relance_delay_min', public.cfg(p_resto, 'relance_delay_min', 5),
      'relance_max', public.cfg(p_resto, 'relance_max', 6),
      'transfer_timeout_min', public.cfg(p_resto, 'transfer_timeout_min', 60),
      'bilan_reminder_min', public.cfg(p_resto, 'bilan_reminder_min', 10)),
    'nb_membres', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif),
    'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif and m.role = 'responsable'),
    'taches_par_categorie', coalesce((select jsonb_object_agg(c.category, c.n) from (select category, count(*) as n from public.tasks where restaurant_id = p_resto and not archived group by category) c), '{}'::jsonb),
    'produits_par_zone', coalesce((select jsonb_object_agg(c.zone, c.n) from (select zone, count(*) as n from public.stock_produits where restaurant_id = p_resto and not archive group by zone) c), '{}'::jsonb)
  );
end;
$$;

revoke all on function public.courses_on(uuid), public.courses_peut(), public.courses_log(uuid, text, uuid, jsonb), public.resto_set_courses(uuid, boolean),
  public.courses_acces_definir(uuid, boolean), public.courses_info(), public.courses_acces_liste(), public.resto_fiche(uuid) from public, anon;
grant execute on function public.courses_on(uuid), public.courses_peut(), public.resto_set_courses(uuid, boolean),
  public.courses_acces_definir(uuid, boolean), public.courses_info(), public.courses_acces_liste(), public.resto_fiche(uuid) to authenticated;
-- courses_log reste interne : aucun droit pour les rôles de l'app.
revoke execute on function public.courses_log(uuid, text, uuid, jsonb) from authenticated;
