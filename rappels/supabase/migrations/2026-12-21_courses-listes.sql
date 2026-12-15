-- =============================================================================
--  MODULE COURSES (étape 3) : les listes de courses.
--  - courses_articles : le catalogue du resto (suggestions, favoris), un article par nom.
--  - courses_lignes   : la liste active d'un magasin (liste active = cloture_le is null).
--  Lecture : toute personne qui a accès à Courses, dans son resto. Écriture : par des fonctions seulement (aucune écriture directe).
--  Responsable ET employé autorisé peuvent ajouter, modifier, déplacer et supprimer des produits.
--  Rejouable sans danger.
-- =============================================================================

create table if not exists public.courses_articles (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null references public.restaurants (id) on delete cascade,
  nom              text not null check (length(btrim(nom)) between 1 and 80),
  unite            text not null default 'pièce' check (length(btrim(unite)) between 1 and 20),
  magasin_id       uuid references public.courses_magasins (id) on delete set null,
  rayon            text not null default 'Autre' check (length(btrim(rayon)) between 1 and 30),
  favori           boolean not null default false,
  note             text check (note is null or length(note) <= 300),
  produit_stock_id uuid references public.stock_produits (id) on delete set null,
  created_at       timestamptz not null default now()
);
create unique index if not exists courses_articles_nom_idx on public.courses_articles (restaurant_id, (lower(btrim(nom))));

create table if not exists public.courses_lignes (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null references public.restaurants (id) on delete cascade,
  magasin_id       uuid not null references public.courses_magasins (id) on delete cascade,
  article_id       uuid references public.courses_articles (id) on delete set null,
  produit_stock_id uuid references public.stock_produits (id) on delete set null,
  nom              text not null check (length(btrim(nom)) between 1 and 80),
  qte              numeric not null default 1 check (qte > 0 and qte <= 100000),
  unite            text not null default 'pièce' check (length(btrim(unite)) between 1 and 20),
  rayon            text not null default 'Autre' check (length(btrim(rayon)) between 1 and 30),
  note             text check (note is null or length(note) <= 300),
  statut           text not null default 'a_acheter' check (statut in ('a_acheter', 'achete', 'partiel', 'introuvable', 'rupture', 'trop_cher')),
  qte_achetee      numeric check (qte_achetee is null or (qte_achetee >= 0 and qte_achetee <= 100000)),
  prix_constate    numeric check (prix_constate is null or (prix_constate >= 0 and prix_constate <= 100000)),
  remplace_par     text check (remplace_par is null or length(remplace_par) <= 80),
  reporte          boolean not null default false,
  motif            text check (motif is null or motif in ('partiel', 'introuvable', 'rupture', 'trop_cher', 'non_fait')),
  source           text not null default 'manuelle' check (source in ('manuelle', 'stock', 'oubli', 'substitut', 'reporte')),
  ajoute_par       uuid references auth.users (id) on delete set null,
  sortie_id        uuid,
  cloture_le       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists courses_lignes_actives_idx on public.courses_lignes (restaurant_id, magasin_id) where cloture_le is null;

alter table public.courses_articles enable row level security;
alter table public.courses_lignes enable row level security;
drop policy if exists courses_articles_select on public.courses_articles;
create policy courses_articles_select on public.courses_articles for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_peut());
drop policy if exists courses_lignes_select on public.courses_lignes;
create policy courses_lignes_select on public.courses_lignes for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_peut());
revoke all on public.courses_articles, public.courses_lignes from public, anon, authenticated;
grant select on public.courses_articles, public.courses_lignes to authenticated;

-- Une personne qui a accès à Courses (responsable, ou employé autorisé) dans MON resto : renvoie le resto, sinon refuse.
create or replace function public.courses_acteur() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if v_resto is null or not public.courses_peut() then raise exception 'accès refusé' using errcode = '42501'; end if;
  return v_resto;
end;
$$;

-- Ajouter un produit à la liste d'un magasin. Même produit déjà à acheter (même unité) : les quantités s'additionnent.
-- p_id (facultatif) : identifiant choisi par le téléphone, pour qu'un envoi rejoué ne crée pas de doublon.
create or replace function public.courses_ligne_ajouter(p_magasin uuid, p_nom text, p_qte numeric, p_unite text, p_rayon text, p_note text, p_source text default 'manuelle', p_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_resto uuid := public.courses_acteur();
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_unite text := coalesce(nullif(btrim(p_unite), ''), 'pièce');
  v_rayon text := coalesce(nullif(btrim(p_rayon), ''), 'Autre');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_src text := coalesce(p_source, 'manuelle');
  v_id uuid; v_art uuid;
begin
  if p_id is not null then
    select id into v_id from public.courses_lignes where id = p_id and restaurant_id = v_resto;
    if found then return v_id; end if;
  end if;
  if length(v_nom) not between 1 and 80 then raise exception 'nom entre 1 et 80 caractères' using errcode = '22023'; end if;
  if p_qte is null or p_qte <= 0 or p_qte > 100000 then raise exception 'quantité invalide' using errcode = '22023'; end if;
  if length(v_unite) > 20 or length(v_rayon) > 30 or length(coalesce(v_note, '')) > 300 then raise exception 'texte trop long' using errcode = '22023'; end if;
  if v_src not in ('manuelle', 'stock', 'oubli', 'substitut', 'reporte') then raise exception 'source invalide' using errcode = '22023'; end if;
  if not exists (select 1 from public.courses_magasins where id = p_magasin and restaurant_id = v_resto and not archive) then
    raise exception 'magasin introuvable' using errcode = '42501';
  end if;

  select id into v_id from public.courses_lignes
   where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null and statut = 'a_acheter'
     and lower(btrim(nom)) = lower(v_nom) and lower(btrim(unite)) = lower(v_unite)
   order by created_at limit 1 for update;
  if found then
    update public.courses_lignes set qte = least(100000, qte + p_qte), updated_at = now() where id = v_id;
    perform public.courses_log(v_resto, 'ligne_fusionnee', v_id, jsonb_build_object('nom', v_nom, 'qte', p_qte));
    return v_id;
  end if;

  if (select count(*) from public.courses_lignes where restaurant_id = v_resto and cloture_le is null) >= 500 then
    raise exception '500 produits au plus' using errcode = '22023';
  end if;

  select id into v_art from public.courses_articles where restaurant_id = v_resto and lower(btrim(nom)) = lower(v_nom);
  if v_art is null and (select count(*) from public.courses_articles where restaurant_id = v_resto) < 1000 then
    insert into public.courses_articles (restaurant_id, nom, unite, magasin_id, rayon) values (v_resto, v_nom, v_unite, p_magasin, v_rayon)
      on conflict (restaurant_id, (lower(btrim(nom)))) do nothing
      returning id into v_art;
  elsif v_art is not null then
    update public.courses_articles set unite = v_unite, magasin_id = p_magasin, rayon = v_rayon where id = v_art;
  end if;

  insert into public.courses_lignes (id, restaurant_id, magasin_id, article_id, nom, qte, unite, rayon, note, source, ajoute_par)
    values (coalesce(p_id, gen_random_uuid()), v_resto, p_magasin, v_art, v_nom, p_qte, v_unite, v_rayon, v_note, v_src, auth.uid())
    returning id into v_id;
  perform public.courses_log(v_resto, 'ligne_ajoutee', v_id, jsonb_build_object('nom', v_nom, 'qte', p_qte, 'source', v_src));
  return v_id;
end;
$$;

-- Modifier un produit encore dans la liste (nom, quantité, unité, rayon, note).
create or replace function public.courses_ligne_modifier(p_id uuid, p_nom text, p_qte numeric, p_unite text, p_rayon text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_resto uuid := public.courses_acteur();
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_unite text := coalesce(nullif(btrim(p_unite), ''), 'pièce');
  v_rayon text := coalesce(nullif(btrim(p_rayon), ''), 'Autre');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if length(v_nom) not between 1 and 80 then raise exception 'nom entre 1 et 80 caractères' using errcode = '22023'; end if;
  if p_qte is null or p_qte <= 0 or p_qte > 100000 then raise exception 'quantité invalide' using errcode = '22023'; end if;
  if length(v_unite) > 20 or length(v_rayon) > 30 or length(coalesce(v_note, '')) > 300 then raise exception 'texte trop long' using errcode = '22023'; end if;
  update public.courses_lignes set nom = v_nom, qte = p_qte, unite = v_unite, rayon = v_rayon, note = v_note, updated_at = now()
   where id = p_id and restaurant_id = v_resto and cloture_le is null;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
  perform public.courses_log(v_resto, 'ligne_modifiee', p_id, jsonb_build_object('nom', v_nom, 'qte', p_qte));
end;
$$;

-- Déplacer un produit vers un autre magasin (s'il y est déjà, les quantités s'additionnent).
create or replace function public.courses_ligne_deplacer(p_id uuid, p_magasin uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur(); l public.courses_lignes; d uuid;
begin
  select * into l from public.courses_lignes where id = p_id and restaurant_id = v_resto and cloture_le is null for update;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
  if not exists (select 1 from public.courses_magasins where id = p_magasin and restaurant_id = v_resto and not archive) then
    raise exception 'magasin introuvable' using errcode = '42501';
  end if;
  if l.magasin_id = p_magasin then return; end if;
  select id into d from public.courses_lignes
   where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null and statut = 'a_acheter' and l.statut = 'a_acheter'
     and lower(btrim(nom)) = lower(btrim(l.nom)) and lower(btrim(unite)) = lower(btrim(l.unite))
   limit 1 for update;
  if found then
    update public.courses_lignes set qte = least(100000, qte + l.qte), updated_at = now() where id = d;
    delete from public.courses_lignes where id = p_id;
  else
    update public.courses_lignes set magasin_id = p_magasin, updated_at = now() where id = p_id;
  end if;
  perform public.courses_log(v_resto, 'ligne_deplacee', p_id, jsonb_build_object('nom', l.nom, 'vers', p_magasin));
end;
$$;

-- Supprimer un produit de la liste.
create or replace function public.courses_ligne_supprimer(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur(); v_nom text;
begin
  delete from public.courses_lignes where id = p_id and restaurant_id = v_resto and cloture_le is null returning nom into v_nom;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
  perform public.courses_log(v_resto, 'ligne_supprimee', p_id, jsonb_build_object('nom', v_nom));
end;
$$;

-- Favori : épingler (ou retirer) un produit du catalogue ; le crée s'il n'existe pas encore.
create or replace function public.courses_favori(p_nom text, p_favori boolean, p_magasin uuid default null, p_unite text default null, p_rayon text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur(); v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
begin
  if length(v_nom) not between 1 and 80 then raise exception 'nom entre 1 et 80 caractères' using errcode = '22023'; end if;
  if p_magasin is not null and not exists (select 1 from public.courses_magasins where id = p_magasin and restaurant_id = v_resto) then
    raise exception 'magasin introuvable' using errcode = '42501';
  end if;
  if exists (select 1 from public.courses_articles where restaurant_id = v_resto and lower(btrim(nom)) = lower(v_nom)) then
    update public.courses_articles set favori = coalesce(p_favori, false) where restaurant_id = v_resto and lower(btrim(nom)) = lower(v_nom);
  else
    if (select count(*) from public.courses_articles where restaurant_id = v_resto) >= 1000 then raise exception '1000 articles au plus' using errcode = '22023'; end if;
    insert into public.courses_articles (restaurant_id, nom, unite, magasin_id, rayon, favori)
      values (v_resto, v_nom, coalesce(nullif(btrim(p_unite), ''), 'pièce'), p_magasin, coalesce(nullif(btrim(p_rayon), ''), 'Autre'), coalesce(p_favori, false));
  end if;
  perform public.courses_log(v_resto, 'favori_defini', null, jsonb_build_object('nom', v_nom, 'favori', coalesce(p_favori, false)));
end;
$$;

-- Produits en alerte au stock (stock < cible) du fournisseur lié à ce magasin, pas encore dans la liste. Lecture seule.
create or replace function public.courses_propositions(p_magasin uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur(); v_four uuid; v_mag boolean;
begin
  select true, fournisseur_id into v_mag, v_four from public.courses_magasins where id = p_magasin and restaurant_id = v_resto and not archive;
  if v_mag is null then raise exception 'magasin introuvable' using errcode = '42501'; end if;
  if v_four is null or not public.stock_on(v_resto) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'nom', p.nom, 'unite', p.unite, 'qte', round(p.cible - p.stock, 2)) order by p.nom)
      from public.stock_produits p
     where p.restaurant_id = v_resto and not p.archive and p.fournisseur_id = v_four and p.cible > p.stock
       and not exists (select 1 from public.courses_lignes l where l.restaurant_id = v_resto and l.magasin_id = p_magasin and l.cloture_le is null
                          and lower(btrim(l.nom)) = lower(btrim(p.nom)))
  ), '[]'::jsonb);
end;
$$;

-- Ajouter à la liste les produits en alerte choisis (jamais sans appui). Renvoie le nombre ajouté.
create or replace function public.courses_propositions_ajouter(p_magasin uuid, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur(); v_four uuid; v_mag boolean; p record; v_n integer := 0;
begin
  select true, fournisseur_id into v_mag, v_four from public.courses_magasins where id = p_magasin and restaurant_id = v_resto and not archive;
  if v_mag is null then raise exception 'magasin introuvable' using errcode = '42501'; end if;
  if v_four is null or not public.stock_on(v_resto) or coalesce(array_length(p_ids, 1), 0) not between 1 and 200 then return 0; end if;
  for p in
    select * from public.stock_produits s
     where s.restaurant_id = v_resto and not s.archive and s.fournisseur_id = v_four and s.cible > s.stock and s.id = any (p_ids)
       and not exists (select 1 from public.courses_lignes l where l.restaurant_id = v_resto and l.magasin_id = p_magasin and l.cloture_le is null and lower(btrim(l.nom)) = lower(btrim(s.nom)))
  loop
    exit when (select count(*) from public.courses_lignes where restaurant_id = v_resto and cloture_le is null) >= 500;
    insert into public.courses_lignes (restaurant_id, magasin_id, produit_stock_id, nom, qte, unite, rayon, source, ajoute_par)
      values (v_resto, p_magasin, p.id, p.nom, round(p.cible - p.stock, 2), p.unite, 'Autre', 'stock', auth.uid());
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then perform public.courses_log(v_resto, 'propositions_ajoutees', p_magasin, jsonb_build_object('nb', v_n)); end if;
  return v_n;
end;
$$;

revoke all on function public.courses_acteur(),
  public.courses_ligne_ajouter(uuid, text, numeric, text, text, text, text, uuid), public.courses_ligne_modifier(uuid, text, numeric, text, text, text),
  public.courses_ligne_deplacer(uuid, uuid), public.courses_ligne_supprimer(uuid), public.courses_favori(text, boolean, uuid, text, text),
  public.courses_propositions(uuid), public.courses_propositions_ajouter(uuid, uuid[]) from public, anon, authenticated;
grant execute on function
  public.courses_ligne_ajouter(uuid, text, numeric, text, text, text, text, uuid), public.courses_ligne_modifier(uuid, text, numeric, text, text, text),
  public.courses_ligne_deplacer(uuid, uuid), public.courses_ligne_supprimer(uuid), public.courses_favori(text, boolean, uuid, text, text),
  public.courses_propositions(uuid), public.courses_propositions_ajouter(uuid, uuid[]) to authenticated;
-- courses_acteur reste interne.
