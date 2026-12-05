-- =============================================================================
--  MODULE STOCK (étape 9, repris de « Commande Express ») : produits, fournisseurs, inventaire, commandes.
--  Chaque resto a SON stock : tout porte restaurant_id, rien n'est lisible d'un autre resto.
--  Le module est une option du resto (restaurants.stock_actif, réglée dans l'écran admin) : éteint, rien n'apparaît et la base refuse tout.
--  Qui peut quoi : le responsable gère produits, fournisseurs et commandes ; les caissiers font l'inventaire (compter le stock) et rien d'autre.
-- =============================================================================

-- ------------------------------------------------------------------- options du resto ---
alter table public.restaurants add column if not exists stock_actif boolean not null default false;
alter table public.restaurants add column if not exists zones_stock text[] not null default array['Frigo', 'Congélateur', 'Sec', 'Boissons', 'Emballages'];

create or replace function public.stock_on(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select stock_actif from public.restaurants where id = p_resto), false);
$$;

-- ------------------------------------------------------------------------------ tables ---
create table if not exists public.stock_fournisseurs (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  nom           text not null check (length(btrim(nom)) between 1 and 60),
  telephone     text check (telephone is null or length(telephone) <= 30),
  email         text check (email is null or length(email) <= 120),
  jours         text[] not null default '{}' check (jours <@ array['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']),
  archive       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create table if not exists public.stock_produits (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  nom            text not null check (length(btrim(nom)) between 1 and 80),
  zone           text not null check (length(btrim(zone)) between 1 and 24),
  unite          text not null default 'pièce' check (length(btrim(unite)) between 1 and 20),
  cond_taille    numeric not null default 1 check (cond_taille > 0 and cond_taille <= 100000),
  cond_libelle   text check (cond_libelle is null or length(cond_libelle) <= 40),
  fournisseur_id uuid references public.stock_fournisseurs (id) on delete set null,
  cible          numeric not null default 0 check (cible >= 0 and cible <= 1000000),
  stock          numeric not null default 0 check (stock >= 0 and stock <= 1000000),
  ordre          integer not null default 0,
  archive        boolean not null default false,
  compte_par     uuid references auth.users (id) on delete set null,
  compte_le      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create table if not exists public.stock_commandes (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  fournisseur_id  uuid references public.stock_fournisseurs (id) on delete set null,
  fournisseur_nom text not null,
  date_commande   date not null default current_date,
  livraison       date,
  statut          text not null default 'envoyee' check (statut in ('brouillon', 'envoyee', 'recue')),
  canal           text check (canal is null or canal in ('whatsapp', 'sms', 'email', 'copie')),
  message         text check (message is null or length(message) <= 4000),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create table if not exists public.stock_commande_lignes (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  commande_id   uuid not null references public.stock_commandes (id) on delete cascade,
  produit_id    uuid references public.stock_produits (id) on delete set null,
  produit_nom   text not null,
  cond_libelle  text,
  unite         text,
  qty           numeric not null check (qty > 0 and qty <= 100000)
);
create index if not exists stock_fournisseurs_resto_idx on public.stock_fournisseurs (restaurant_id);
create index if not exists stock_produits_resto_idx on public.stock_produits (restaurant_id, archive);
create index if not exists stock_commandes_resto_idx on public.stock_commandes (restaurant_id, date_commande desc);
create index if not exists stock_commande_lignes_cmd_idx on public.stock_commande_lignes (commande_id);

-- ------------------------------------------------------------ resto posé par la base ---
create or replace function public.set_resto_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.current_resto(), new.restaurant_id);
  return new;
end;
$$;
-- Un produit ne peut venir que d'un fournisseur DU MÊME resto.
create or replace function public.stock_check_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.fournisseur_id is not null and not exists (select 1 from public.stock_fournisseurs f where f.id = new.fournisseur_id and f.restaurant_id = new.restaurant_id) then
    raise exception 'fournisseur d''un autre resto' using errcode = '22023';
  end if;
  -- la zone doit exister dans la liste du resto (réglée dans l'écran admin)
  if new.archive is not true and not exists (select 1 from public.restaurants r where r.id = new.restaurant_id and new.zone = any (r.zones_stock)) then
    raise exception 'zone inconnue : %', new.zone using errcode = '22023';
  end if;
  return new;
end;
$$;
create or replace function public.stock_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['stock_fournisseurs', 'stock_produits', 'stock_commandes'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_resto', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.set_resto_stock()', t || '_set_resto', t);
    execute format('drop trigger if exists %I on public.%I', t || '_keep_resto', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.keep_resto()', t || '_keep_resto', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.stock_touch()', t || '_touch', t);
  end loop;
end $$;
drop trigger if exists stock_produits_zz_refs on public.stock_produits;
create trigger stock_produits_zz_refs before insert or update on public.stock_produits for each row execute function public.stock_check_refs();

-- ------------------------------------------------------------------ règles d'accès (RLS) ---
alter table public.stock_fournisseurs   enable row level security;
alter table public.stock_produits       enable row level security;
alter table public.stock_commandes      enable row level security;
alter table public.stock_commande_lignes enable row level security;

-- Lecture : produits pour tous les membres du resto (inventaire) ; fournisseurs et commandes pour le responsable seulement.
drop policy if exists stock_produits_select on public.stock_produits;
create policy stock_produits_select on public.stock_produits for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id));
drop policy if exists stock_fournisseurs_select on public.stock_fournisseurs;
create policy stock_fournisseurs_select on public.stock_fournisseurs for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());
drop policy if exists stock_commandes_select on public.stock_commandes;
create policy stock_commandes_select on public.stock_commandes for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());
drop policy if exists stock_lignes_select on public.stock_commande_lignes;
create policy stock_lignes_select on public.stock_commande_lignes for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());

-- Écriture directe : responsable, dans son resto, module allumé (les commandes passent par des fonctions).
drop policy if exists stock_produits_write on public.stock_produits;
create policy stock_produits_write on public.stock_produits for all to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager())
  with check (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());
drop policy if exists stock_fournisseurs_write on public.stock_fournisseurs;
create policy stock_fournisseurs_write on public.stock_fournisseurs for all to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager())
  with check (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());

revoke all on public.stock_fournisseurs, public.stock_produits, public.stock_commandes, public.stock_commande_lignes from public, anon, authenticated;
grant select, insert, update, delete on public.stock_fournisseurs to authenticated;
grant select, delete on public.stock_produits to authenticated;
-- (le compteur « compté par / le » ne s'écrit pas à la main : seule stock_compter le fait)
grant insert (nom, zone, unite, cond_taille, cond_libelle, fournisseur_id, cible, stock, ordre, archive) on public.stock_produits to authenticated;
grant update (nom, zone, unite, cond_taille, cond_libelle, fournisseur_id, cible, stock, ordre, archive) on public.stock_produits to authenticated;
grant select on public.stock_commandes, public.stock_commande_lignes to authenticated;

-- ------------------------------------------------------------------ l'inventaire (tous les membres) ---
-- Compter un produit : tout membre du resto (caissier compris) peut fixer le stock, rien d'autre.
create or replace function public.stock_compter(p_produit uuid, p_stock numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if auth.uid() is null or v_resto is null or not public.stock_on(v_resto) then raise exception 'stock indisponible' using errcode = '42501'; end if;
  if p_stock is null or p_stock < 0 or p_stock > 1000000 then raise exception 'quantité invalide' using errcode = '22023'; end if;
  update public.stock_produits set stock = round(p_stock, 2), compte_par = auth.uid(), compte_le = now()
   where id = p_produit and restaurant_id = v_resto and not archive;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
end;
$$;

-- ----------------------------------------------------------------------------- commandes ---
-- Enregistre une commande (une par fournisseur) avec ses lignes, d'un seul coup. p_lignes : [{produit_id, qty}].
create or replace function public.stock_commande_enregistrer(p_fournisseur uuid, p_livraison date, p_canal text, p_message text, p_lignes jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto(); v_id uuid; v_nom text; l jsonb; p public.stock_produits; n integer := 0;
begin
  if v_resto is null or not public.is_manager() or not public.stock_on(v_resto) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_canal is null or p_canal not in ('whatsapp', 'sms', 'email', 'copie') then raise exception 'canal invalide' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lignes, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lignes) not between 1 and 200 then raise exception 'commande vide ou trop longue' using errcode = '22023'; end if;
  if p_fournisseur is null then v_nom := 'Sans fournisseur';
  else
    select nom into v_nom from public.stock_fournisseurs where id = p_fournisseur and restaurant_id = v_resto;
    if v_nom is null then raise exception 'fournisseur introuvable' using errcode = '42501'; end if;
  end if;
  insert into public.stock_commandes (restaurant_id, fournisseur_id, fournisseur_nom, livraison, statut, canal, message, created_by)
    values (v_resto, p_fournisseur, v_nom, p_livraison, 'envoyee', p_canal, left(p_message, 4000), auth.uid()) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lignes) loop
    if jsonb_typeof(l -> 'qty') <> 'number' or (l ->> 'qty')::numeric <= 0 or (l ->> 'qty')::numeric > 100000 then raise exception 'quantité invalide' using errcode = '22023'; end if;
    select * into p from public.stock_produits where id = (l ->> 'produit_id')::uuid and restaurant_id = v_resto;
    if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
    insert into public.stock_commande_lignes (restaurant_id, commande_id, produit_id, produit_nom, cond_libelle, unite, qty)
      values (v_resto, v_id, p.id, p.nom, p.cond_libelle, p.unite, round((l ->> 'qty')::numeric, 2));
    n := n + 1;
  end loop;
  return v_id;
end;
$$;

-- Statut d'une commande ; « reçue » peut ajouter les quantités au stock.
create or replace function public.stock_commande_statut(p_id uuid, p_statut text, p_ajouter boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto(); c public.stock_commandes;
begin
  if v_resto is null or not public.is_manager() or not public.stock_on(v_resto) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_statut is null or p_statut not in ('brouillon', 'envoyee', 'recue') then raise exception 'statut invalide' using errcode = '22023'; end if;
  select * into c from public.stock_commandes where id = p_id and restaurant_id = v_resto for update;
  if not found then raise exception 'commande introuvable' using errcode = '42501'; end if;
  if p_statut = 'recue' and c.statut <> 'recue' and coalesce(p_ajouter, false) then
    update public.stock_produits s set stock = least(1000000, s.stock + l.qty)
      from public.stock_commande_lignes l where l.commande_id = c.id and s.id = l.produit_id and s.restaurant_id = v_resto;
  end if;
  update public.stock_commandes set statut = p_statut where id = p_id;
end;
$$;

-- --------------------------------------------------------------- option du resto (admin) ---
create or replace function public.resto_set_stock(p_resto uuid, p_actif boolean, p_zones text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare z text; v_zones text[] := '{}'; v_old text[]; n integer;
begin
  perform public.admin_assert(p_resto);
  select zones_stock into v_old from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  foreach z in array coalesce(p_zones, '{}'::text[]) loop
    z := btrim(z);
    if length(z) = 0 or exists (select 1 from unnest(v_zones) x where lower(x) = lower(z)) then continue; end if;
    if length(z) > 24 then raise exception 'zone trop longue (24 caractères)' using errcode = '22023'; end if;
    v_zones := v_zones || z;
  end loop;
  if coalesce(array_length(v_zones, 1), 0) not between 1 and 12 then raise exception 'entre 1 et 12 zones' using errcode = '22023'; end if;
  -- une zone retirée ne doit plus contenir de produit
  foreach z in array v_old loop
    if z = any (v_zones) then continue; end if;
    select count(*) into n from public.stock_produits where restaurant_id = p_resto and zone = z and not archive;
    if n > 0 then raise exception '% produit(s) sont encore dans « % » : déplace-les d''abord', n, z using errcode = '22023'; end if;
  end loop;
  update public.restaurants set stock_actif = coalesce(p_actif, false), zones_stock = v_zones, updated_at = now() where id = p_resto;
end;
$$;

-- La fiche complète (écran admin) donne aussi l'option stock.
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
    'stock_actif', r.stock_actif, 'zones_stock', to_jsonb(r.zones_stock),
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

-- Le module est-il allumé pour MON resto ? (lu par l'app pour afficher ou cacher le stock ; sans rien révéler d'autre)
create or replace function public.stock_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.stock_on(public.current_resto())
    then jsonb_build_object('actif', true, 'zones', (select to_jsonb(zones_stock) from public.restaurants where id = public.current_resto()))
    else jsonb_build_object('actif', false, 'zones', '[]'::jsonb) end;
$$;

revoke all on function public.stock_on(uuid), public.stock_compter(uuid, numeric), public.stock_commande_enregistrer(uuid, date, text, text, jsonb),
  public.stock_commande_statut(uuid, text, boolean), public.resto_set_stock(uuid, boolean, text[]), public.resto_fiche(uuid), public.stock_info() from public, anon;
grant execute on function public.stock_on(uuid), public.stock_compter(uuid, numeric), public.stock_commande_enregistrer(uuid, date, text, text, jsonb),
  public.stock_commande_statut(uuid, text, boolean), public.resto_set_stock(uuid, boolean, text[]), public.resto_fiche(uuid), public.stock_info() to authenticated;
