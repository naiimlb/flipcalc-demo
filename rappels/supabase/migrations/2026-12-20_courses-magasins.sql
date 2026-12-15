-- =============================================================================
--  MODULE COURSES (étape 2) : les magasins.
--  Un magasin = une liste de courses (Salamarket, Metro…). Les 4 magasins de départ sont créés quand on allume le module.
--  - Lecture : toute personne qui a accès à Courses (responsable, ou employé autorisé), dans son resto seulement.
--  - Écriture : responsable seulement, par des fonctions (aucune écriture directe sur la table), journalisée.
--  Rejouable sans danger.
-- =============================================================================

create table if not exists public.courses_magasins (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  nom            text not null check (length(btrim(nom)) between 1 and 40),
  ordre          integer not null default 0,
  rayons         text[] not null default array['Fruits et légumes', 'Boucherie', 'Poissonnerie', 'Frais', 'Surgelés', 'Épicerie', 'Boissons', 'Emballages', 'Hygiène', 'Autre'],
  fournisseur_id uuid references public.stock_fournisseurs (id) on delete set null,
  archive        boolean not null default false,
  created_at     timestamptz not null default now()
);
create unique index if not exists courses_magasins_nom_idx on public.courses_magasins (restaurant_id, lower(btrim(nom))) where not archive;
create index if not exists courses_magasins_resto_idx on public.courses_magasins (restaurant_id, archive, ordre);

alter table public.courses_magasins enable row level security;
drop policy if exists courses_magasins_select on public.courses_magasins;
create policy courses_magasins_select on public.courses_magasins for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_peut());
revoke all on public.courses_magasins from public, anon, authenticated;
grant select on public.courses_magasins to authenticated;

-- Le responsable de MON resto, module allumé : renvoie le resto, sinon refuse.
create or replace function public.courses_gerant() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if v_resto is null or not public.is_manager() or not public.courses_on(v_resto) then
    raise exception 'réservé au responsable' using errcode = '42501';
  end if;
  return v_resto;
end;
$$;

-- Les 4 magasins de départ (interne). Ne fait rien si le resto a déjà des magasins, même archivés : éteindre puis rallumer ne duplique rien.
create or replace function public.courses_magasins_semer(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.courses_magasins where restaurant_id = p_resto) then return; end if;
  insert into public.courses_magasins (restaurant_id, nom, ordre)
    select p_resto, m.nom, m.ordre from (values ('Salamarket', 0), ('Inter resto', 1), ('Metro', 2), ('Candy Market', 3)) as m (nom, ordre);
  perform public.courses_log(p_resto, 'magasins_crees', null, jsonb_build_object('nb', 4));
end;
$$;

-- Allumer / éteindre le module : à l'allumage, les magasins de départ sont créés.
create or replace function public.resto_set_courses(p_resto uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_assert(p_resto);
  update public.restaurants set courses_actif = coalesce(p_actif, false), updated_at = now() where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  perform public.courses_log(p_resto, case when coalesce(p_actif, false) then 'module_allume' else 'module_eteint' end, null, '{}'::jsonb);
  if coalesce(p_actif, false) then perform public.courses_magasins_semer(p_resto); end if;
end;
$$;

-- Ajouter un magasin (20 au plus par resto).
create or replace function public.courses_magasin_creer(p_nom text, p_fournisseur uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); v_id uuid;
begin
  if length(v_nom) not between 1 and 40 then raise exception 'nom entre 1 et 40 caractères' using errcode = '22023'; end if;
  if (select count(*) from public.courses_magasins where restaurant_id = v_resto and not archive) >= 20 then raise exception '20 magasins au plus' using errcode = '22023'; end if;
  if p_fournisseur is not null and not exists (select 1 from public.stock_fournisseurs where id = p_fournisseur and restaurant_id = v_resto) then
    raise exception 'fournisseur introuvable' using errcode = '42501';
  end if;
  insert into public.courses_magasins (restaurant_id, nom, ordre, fournisseur_id)
    values (v_resto, v_nom, coalesce((select max(ordre) + 1 from public.courses_magasins where restaurant_id = v_resto), 0), p_fournisseur)
    returning id into v_id;
  perform public.courses_log(v_resto, 'magasin_cree', v_id, jsonb_build_object('nom', v_nom));
  return v_id;
end;
$$;

-- Renommer, lier à un fournisseur (ou délier : null), archiver ou restaurer.
create or replace function public.courses_magasin_modifier(p_id uuid, p_nom text, p_fournisseur uuid, p_archive boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); m public.courses_magasins;
begin
  if length(v_nom) not between 1 and 40 then raise exception 'nom entre 1 et 40 caractères' using errcode = '22023'; end if;
  select * into m from public.courses_magasins where id = p_id and restaurant_id = v_resto for update;
  if not found then raise exception 'magasin introuvable' using errcode = '42501'; end if;
  if p_fournisseur is not null and not exists (select 1 from public.stock_fournisseurs where id = p_fournisseur and restaurant_id = v_resto) then
    raise exception 'fournisseur introuvable' using errcode = '42501';
  end if;
  if m.archive and not coalesce(p_archive, false)
     and (select count(*) from public.courses_magasins where restaurant_id = v_resto and not archive) >= 20 then
    raise exception '20 magasins au plus' using errcode = '22023';
  end if;
  update public.courses_magasins set nom = v_nom, fournisseur_id = p_fournisseur, archive = coalesce(p_archive, false) where id = p_id;
  perform public.courses_log(v_resto, case when coalesce(p_archive, false) and not m.archive then 'magasin_archive'
                                           when not coalesce(p_archive, false) and m.archive then 'magasin_restaure'
                                           else 'magasin_modifie' end, p_id, jsonb_build_object('nom', v_nom));
end;
$$;

-- Ordre d'affichage : la liste donne le nouvel ordre ; tous les magasins cités doivent être ceux de MON resto.
create or replace function public.courses_magasin_ordonner(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant();
begin
  if coalesce(array_length(p_ids, 1), 0) not between 1 and 40 then raise exception 'liste invalide' using errcode = '22023'; end if;
  if (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.courses_magasins where id = x and restaurant_id = v_resto)) then
    raise exception 'magasin introuvable' using errcode = '42501';
  end if;
  update public.courses_magasins m set ordre = o.n - 1 from unnest(p_ids) with ordinality as o (id, n) where m.id = o.id and m.restaurant_id = v_resto;
  perform public.courses_log(v_resto, 'magasins_ordonnes', null, '{}'::jsonb);
end;
$$;

revoke all on function public.courses_gerant(), public.courses_magasins_semer(uuid), public.resto_set_courses(uuid, boolean),
  public.courses_magasin_creer(text, uuid), public.courses_magasin_modifier(uuid, text, uuid, boolean), public.courses_magasin_ordonner(uuid[]) from public, anon, authenticated;
grant execute on function public.resto_set_courses(uuid, boolean), public.courses_magasin_creer(text, uuid),
  public.courses_magasin_modifier(uuid, text, uuid, boolean), public.courses_magasin_ordonner(uuid[]) to authenticated;
-- courses_gerant et courses_magasins_semer restent internes : aucun droit pour les rôles de l'app.
