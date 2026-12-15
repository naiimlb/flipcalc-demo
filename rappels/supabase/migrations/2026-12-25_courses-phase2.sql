-- =============================================================================
--  MODULE COURSES (phase 2) : photos, prix payés (visibles du responsable seulement), ticket, mise à jour du stock.
--  - courses_lignes.photo_path + courses_ligne_photo : photo d'un produit (bucket privé « courses-photos », dossier du resto).
--  - courses_prix (par ligne, en cours de courses) et courses_sorties_prive (total, détail, ticket, décision stock) : lisibles par le responsable seulement.
--    Les employés autorisés SAISISSENT un prix (action « prix » de courses_appliquer) mais ne peuvent jamais le relire.
--  - courses_sortie_ticket : photo du ticket de caisse (dossier « tickets » : lecture réservée au responsable).
--  - courses_stock_propositions / courses_stock_appliquer : ce qui a été acheté peut être ajouté au stock (le responsable valide, une seule fois).
--  Les fonctions courses_appliquer et courses_terminer sont recréées avec la MÊME signature.
--  Rejouable sans danger.
-- =============================================================================

alter table public.courses_lignes add column if not exists photo_path text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'courses_lignes_photo_len') then
    alter table public.courses_lignes add constraint courses_lignes_photo_len check (photo_path is null or length(photo_path) <= 200);
  end if;
end $$;

create table if not exists public.courses_prix (
  ligne_id      uuid primary key references public.courses_lignes (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  prix          numeric not null check (prix >= 0 and prix <= 100000),
  par           uuid references auth.users (id) on delete set null
);
create table if not exists public.courses_sorties_prive (
  sortie_id     uuid primary key references public.courses_sorties (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  total         numeric check (total is null or (total >= 0 and total <= 10000000)),
  detail        jsonb not null default '[]'::jsonb,
  ticket_path   text check (ticket_path is null or length(ticket_path) <= 200),
  stock_decision text check (stock_decision is null or stock_decision in ('applique', 'ignore')),
  stock_le      timestamptz
);
create index if not exists courses_sorties_prive_resto_idx on public.courses_sorties_prive (restaurant_id);
alter table public.courses_prix enable row level security;
alter table public.courses_sorties_prive enable row level security;
revoke all on public.courses_prix from public, anon, authenticated;            -- interne : jamais lisible par l'app
revoke all on public.courses_sorties_prive from public, anon, authenticated;
drop policy if exists courses_sorties_prive_select on public.courses_sorties_prive;
create policy courses_sorties_prive_select on public.courses_sorties_prive for select to authenticated
  using (restaurant_id = public.current_resto() and public.is_manager() and public.courses_on(restaurant_id));
grant select on public.courses_sorties_prive to authenticated;

-- ---------------------------------------------------------------------------- stockage des photos ---
do $$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('courses-photos', 'courses-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
      on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
    execute 'drop policy if exists courses_photos_select on storage.objects';
    execute 'drop policy if exists courses_photos_insert on storage.objects';
    execute 'drop policy if exists courses_photos_delete on storage.objects';
    -- {resto}/photos/… : tout membre ayant accès à Courses dans CE resto ; {resto}/tickets/… : dépôt par eux, lecture et suppression par le responsable.
    execute $p$create policy courses_photos_select on storage.objects for select to authenticated
      using (bucket_id = 'courses-photos' and (storage.foldername(name))[1] = public.current_resto()::text and public.courses_peut()
             and ((storage.foldername(name))[2] = 'photos' or ((storage.foldername(name))[2] = 'tickets' and public.is_manager())))$p$;
    execute $p$create policy courses_photos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'courses-photos' and (storage.foldername(name))[1] = public.current_resto()::text and public.courses_peut()
             and (storage.foldername(name))[2] in ('photos', 'tickets'))$p$;
    execute $p$create policy courses_photos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'courses-photos' and (storage.foldername(name))[1] = public.current_resto()::text and public.courses_peut()
             and ((storage.foldername(name))[2] = 'photos' or ((storage.foldername(name))[2] = 'tickets' and public.is_manager())))$p$;
  end if;
end $$;

-- Photo d'un produit (null = retirer). Le chemin doit être dans le dossier photos de MON resto.
create or replace function public.courses_ligne_photo(p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur();
begin
  if p_path is not null and (length(p_path) > 200 or p_path !~ ('^' || v_resto::text || '/photos/[A-Za-z0-9._-]+$') or p_path like '%..%') then
    raise exception 'chemin invalide' using errcode = '22023';
  end if;
  update public.courses_lignes set photo_path = p_path, updated_at = now() where id = p_id and restaurant_id = v_resto and cloture_le is null;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
  perform public.courses_log(v_resto, case when p_path is null then 'photo_retiree' else 'photo_ajoutee' end, p_id, '{}'::jsonb);
end;
$$;

-- Ticket de caisse d'une sortie (null = retirer) : celui qui a fait les courses ou le responsable.
create or replace function public.courses_sortie_ticket(p_sortie uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_acteur(); s public.courses_sorties;
begin
  if p_path is not null and (length(p_path) > 200 or p_path !~ ('^' || v_resto::text || '/tickets/[A-Za-z0-9._-]+$') or p_path like '%..%') then
    raise exception 'chemin invalide' using errcode = '22023';
  end if;
  select * into s from public.courses_sorties where id = p_sortie and restaurant_id = v_resto;
  if not found or not (s.par = auth.uid() or public.is_manager()) then raise exception 'sortie introuvable' using errcode = '42501'; end if;
  insert into public.courses_sorties_prive (sortie_id, restaurant_id, ticket_path) values (p_sortie, v_resto, p_path)
    on conflict (sortie_id) do update set ticket_path = excluded.ticket_path;
  perform public.courses_log(v_resto, case when p_path is null then 'ticket_retire' else 'ticket_ajoute' end, p_sortie, '{}'::jsonb);
end;
$$;

-- ----------------------------------------------------------------------------------------- stock ---
-- Ce qui a été acheté et se retrouve dans le stock (produit lié, sinon même nom), avec la quantité à ajouter. Responsable, module stock allumé.
create or replace function public.courses_stock_propositions(p_sortie uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); s public.courses_sorties; v_dec text; v_items jsonb;
begin
  select * into s from public.courses_sorties where id = p_sortie and restaurant_id = v_resto;
  if not found then raise exception 'sortie introuvable' using errcode = '42501'; end if;
  select stock_decision into v_dec from public.courses_sorties_prive where sortie_id = p_sortie;
  if not public.stock_on(v_resto) then return jsonb_build_object('stock', false, 'decision', v_dec, 'items', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('produit', sp.id, 'nom', x ->> 'nom', 'produit_nom', sp.nom, 'ajout', (x ->> 'achetee')::numeric,
           'unite', x ->> 'unite', 'stock_unite', sp.unite, 'stock', sp.stock,
           'meme_unite', lower(btrim(x ->> 'unite')) = lower(btrim(sp.unite))) order by sp.nom), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(coalesce(s.rapport -> 'achetes', '[]'::jsonb)) x
    join public.stock_produits sp on sp.restaurant_id = v_resto and not sp.archive
      and ((x ->> 'produit') is not null and sp.id = (x ->> 'produit')::uuid
           or (x ->> 'produit') is null and lower(btrim(sp.nom)) = lower(btrim(x ->> 'nom')))
   where x ->> 'remplace_par' is null;
  return jsonb_build_object('stock', true, 'decision', v_dec, 'items', v_items);
end;
$$;

-- Applique (p_appliquer = true) ou refuse (false) l'ajout au stock, une seule fois par sortie. Seuls les produits de même unité sont ajoutés.
create or replace function public.courses_stock_appliquer(p_sortie uuid, p_appliquer boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); s public.courses_sorties; v_dec text; i jsonb; v_n integer := 0;
begin
  if not public.stock_on(v_resto) then raise exception 'stock indisponible' using errcode = '42501'; end if;
  select * into s from public.courses_sorties where id = p_sortie and restaurant_id = v_resto for update;
  if not found then raise exception 'sortie introuvable' using errcode = '42501'; end if;
  select stock_decision into v_dec from public.courses_sorties_prive where sortie_id = p_sortie;
  if v_dec is not null then raise exception 'déjà traité' using errcode = '22023'; end if;
  if coalesce(p_appliquer, false) then
    for i in select value from jsonb_array_elements(public.courses_stock_propositions(p_sortie) -> 'items') loop
      if (i ->> 'meme_unite')::boolean and (i ->> 'ajout')::numeric > 0 then
        update public.stock_produits set stock = least(stock + (i ->> 'ajout')::numeric, 1000000), updated_at = now()
         where id = (i ->> 'produit')::uuid and restaurant_id = v_resto;
        v_n := v_n + 1;
      end if;
    end loop;
  end if;
  insert into public.courses_sorties_prive (sortie_id, restaurant_id, stock_decision, stock_le) values (p_sortie, v_resto, case when coalesce(p_appliquer, false) then 'applique' else 'ignore' end, now())
    on conflict (sortie_id) do update set stock_decision = excluded.stock_decision, stock_le = excluded.stock_le;
  perform public.courses_log(v_resto, case when coalesce(p_appliquer, false) then 'stock_applique' else 'stock_ignore' end, p_sortie, jsonb_build_object('nb', v_n));
  return v_n;
end;
$$;

-- ------------------------------------------------------------ fonctions recréées (même signature) ---
create or replace function public.courses_appliquer(p_actions jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_resto uuid := public.courses_acteur();
  a jsonb; v_id uuid; v_t text; v_ligne uuid; v_qte numeric; v_prix numeric; v_par text;
  v_ok integer := 0; v_dup integer := 0; v_ign integer := 0; v_ids jsonb := '[]'::jsonb;
  v_done boolean; l public.courses_lignes;
begin
  if p_actions is null or jsonb_typeof(p_actions) <> 'array' or jsonb_array_length(p_actions) > 200 then
    raise exception 'lot invalide' using errcode = '22023';
  end if;
  for a in select value from jsonb_array_elements(p_actions) loop
    v_done := false;
    begin
      v_id := (a ->> 'id')::uuid;
      v_t := a ->> 't';
      v_ligne := (a ->> 'ligne')::uuid;
      if exists (select 1 from public.courses_actions where id = v_id) then
        v_dup := v_dup + 1;
      else
        v_done := true;
        if v_t = 'ajout' then
          perform public.courses_ligne_ajouter((a ->> 'magasin')::uuid, a ->> 'nom', (a ->> 'qte')::numeric, a ->> 'unite', a ->> 'rayon', a ->> 'note', 'oubli', v_ligne);
        else
          select * into l from public.courses_lignes where id = v_ligne and restaurant_id = v_resto and cloture_le is null for update;
          if not found then
            v_done := false;
          elsif v_t = 'achete' then
            update public.courses_lignes set statut = 'achete', qte_achetee = qte, motif = null, prix_constate = null, remplace_par = null, updated_at = now() where id = v_ligne;
          elsif v_t = 'partiel' then
            v_qte := (a ->> 'qte')::numeric;
            if v_qte is null or v_qte < 0 or v_qte > 100000 then raise exception 'quantité invalide'; end if;
            if v_qte >= l.qte then
              update public.courses_lignes set statut = 'achete', qte_achetee = qte, motif = null, updated_at = now() where id = v_ligne;
            else
              update public.courses_lignes set statut = 'partiel', qte_achetee = v_qte, motif = 'partiel', prix_constate = null, remplace_par = null, updated_at = now() where id = v_ligne;
            end if;
          elsif v_t in ('introuvable', 'rupture') then
            update public.courses_lignes set statut = v_t, qte_achetee = 0, motif = v_t, prix_constate = null, remplace_par = null, updated_at = now() where id = v_ligne;
          elsif v_t = 'trop_cher' then
            v_prix := nullif(a ->> 'prix', '')::numeric;
            if v_prix is not null and (v_prix < 0 or v_prix > 100000) then raise exception 'prix invalide'; end if;
            update public.courses_lignes set statut = 'trop_cher', qte_achetee = 0, motif = 'trop_cher', prix_constate = v_prix, remplace_par = null, updated_at = now() where id = v_ligne;
          elsif v_t = 'remplace' then
            v_par := left(btrim(coalesce(a ->> 'par', '')), 80);
            if v_par = '' then raise exception 'remplaçant manquant'; end if;
            update public.courses_lignes set statut = 'achete', qte_achetee = qte, motif = null, prix_constate = null, remplace_par = v_par, updated_at = now() where id = v_ligne;
          elsif v_t = 'annule' then
            update public.courses_lignes set statut = 'a_acheter', qte_achetee = null, motif = null, prix_constate = null, remplace_par = null, updated_at = now() where id = v_ligne;
            delete from public.courses_prix where ligne_id = v_ligne;
          elsif v_t = 'prix' then
            -- prix payé pour cette ligne : visible du responsable seulement (table à part)
            v_prix := nullif(a ->> 'prix', '')::numeric;
            if v_prix is null then
              delete from public.courses_prix where ligne_id = v_ligne;
            else
              if v_prix < 0 or v_prix > 100000 then raise exception 'prix invalide'; end if;
              insert into public.courses_prix (ligne_id, restaurant_id, prix, par) values (v_ligne, v_resto, round(v_prix, 2), auth.uid())
                on conflict (ligne_id) do update set prix = excluded.prix, par = excluded.par;
            end if;
          else
            raise exception 'action inconnue';
          end if;
        end if;
        if v_done then
          insert into public.courses_actions (id, restaurant_id, user_id) values (v_id, v_resto, auth.uid());
          perform public.courses_log(v_resto, 'action_' || v_t, v_ligne, '{}'::jsonb);
          v_ok := v_ok + 1;
        else
          v_ign := v_ign + 1;
        end if;
      end if;
      v_ids := v_ids || to_jsonb(v_id::text);
    exception when others then
      -- action invalide (identifiant illisible, quantité absurde, magasin d'un autre resto…) : ignorée, le reste du lot continue
      v_ign := v_ign + 1;
      if v_id is not null then v_ids := v_ids || to_jsonb(v_id::text); end if;
    end;
    v_id := null;
  end loop;
  return jsonb_build_object('appliquees', v_ok, 'doublons', v_dup, 'ignorees', v_ign, 'ids', v_ids);
end;
$$;


create or replace function public.courses_terminer(p_magasin uuid, p_cle uuid, p_debut timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_resto uuid := public.courses_acteur();
  v_total numeric; v_np integer; v_detail jsonb;
  v_id uuid; v_nom text; v_prenom text; v_rapport jsonb; v_manq integer; v_ach integer; v_remp integer; m uuid; v_resume text;
begin
  if p_cle is null then raise exception 'clé manquante' using errcode = '22023'; end if;
  select id into v_id from public.courses_sorties where cle = p_cle and restaurant_id = v_resto;
  if found then return v_id; end if;
  select nom into v_nom from public.courses_magasins where id = p_magasin and restaurant_id = v_resto;
  if not found then raise exception 'magasin introuvable' using errcode = '42501'; end if;
  if not exists (select 1 from public.courses_lignes where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null) then
    raise exception 'rien à terminer' using errcode = '22023';
  end if;
  select prenom into v_prenom from public.profiles where id = auth.uid();

  select jsonb_build_object(
    'achetes', coalesce((select jsonb_agg(jsonb_build_object('ligne', id, 'nom', nom, 'qte', qte, 'unite', unite, 'achetee', coalesce(qte_achetee, qte), 'remplace_par', remplace_par, 'produit', produit_stock_id) order by rayon, nom)
                          from public.courses_lignes where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null and (statut = 'achete' or (statut = 'partiel' and coalesce(qte_achetee, 0) > 0))), '[]'::jsonb),
    'manquants', coalesce((select jsonb_agg(jsonb_build_object('ligne', id, 'nom', nom, 'qte', qte, 'unite', unite,
                              'motif', case when statut = 'a_acheter' then 'non_fait' else statut end,
                              'achetee', case when statut = 'partiel' then qte_achetee end,
                              'reste', case when statut = 'partiel' then qte - coalesce(qte_achetee, 0) else qte end,
                              'prix', prix_constate) order by rayon, nom)
                            from public.courses_lignes where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null and statut <> 'achete'), '[]'::jsonb)
  ) into v_rapport;
  v_manq := jsonb_array_length(v_rapport -> 'manquants');
  v_ach := jsonb_array_length(v_rapport -> 'achetes');
  v_remp := (select count(*) from jsonb_array_elements(v_rapport -> 'achetes') x where x ->> 'remplace_par' is not null);

  insert into public.courses_sorties (cle, restaurant_id, magasin_id, magasin_nom, par, par_prenom, debut, rapport, a_traiter)
    values (p_cle, v_resto, p_magasin, v_nom, auth.uid(), v_prenom, p_debut, v_rapport, v_manq)
    returning id into v_id;

  -- Prix payés (saisis par le téléphone, visibles du responsable seulement) : on fige le total de cette sortie, puis on libère les lignes.
  select coalesce(sum(p.prix), 0), count(p.ligne_id), coalesce(jsonb_agg(jsonb_build_object('nom', l.nom, 'prix', p.prix) order by l.nom), '[]'::jsonb)
    into v_total, v_np, v_detail
    from public.courses_prix p join public.courses_lignes l on l.id = p.ligne_id
   where l.restaurant_id = v_resto and l.magasin_id = p_magasin and l.cloture_le is null and l.statut in ('achete', 'partiel');
  insert into public.courses_sorties_prive (sortie_id, restaurant_id, total, detail) values (v_id, v_resto, case when v_np > 0 then v_total end, v_detail);
  delete from public.courses_prix where ligne_id in (select id from public.courses_lignes where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null);

  -- Les produits achetés quittent la liste ; les autres restent, marqués « reportés ».
  update public.courses_lignes set cloture_le = now(), sortie_id = v_id, updated_at = now()
   where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null and statut = 'achete';
  update public.courses_lignes
     set qte = case when statut = 'partiel' then greatest(qte - coalesce(qte_achetee, 0), 0.01) else qte end,
         motif = case when statut = 'a_acheter' then 'non_fait' else statut end,
         statut = 'a_acheter', qte_achetee = null, remplace_par = null, reporte = true, source = 'reporte', sortie_id = v_id, updated_at = now()
   where restaurant_id = v_resto and magasin_id = p_magasin and cloture_le is null;
  -- Les manquants encore à traiter des sorties précédentes de ce magasin sont repris dans celle-ci : on ne les compte qu'une fois.
  update public.courses_sorties set a_traiter = 0 where restaurant_id = v_resto and magasin_id = p_magasin and id <> v_id and a_traiter > 0;
  perform public.courses_log(v_resto, 'courses_terminees', v_id, jsonb_build_object('magasin', v_nom, 'achetes', v_ach, 'manquants', v_manq));

  -- Prévenir les responsables (sauf celui qui vient de terminer), selon leur réglage de notifications.
  v_resume := v_nom || ' : ' || v_ach || (case when v_ach > 1 then ' achetés' else ' acheté' end)
    || case when v_manq > 0 then ', ' || v_manq || (case when v_manq > 1 then ' manquants' else ' manquant' end) else '' end
    || case when v_remp > 0 then ', ' || v_remp || (case when v_remp > 1 then ' remplacés' else ' remplacé' end) else '' end;
  for m in select p.id from public.profiles p
            where p.restaurant_id = v_resto and p.role = 'responsable' and p.id <> auth.uid() and public.manager_wants_notice(p.id) loop
    insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail)
      values (m, 'courses', null, public.current_service_date(), coalesce(v_prenom, 'Un collègue'), v_resume);
  end loop;
  return v_id;
end;
$$;


revoke all on function public.courses_appliquer(jsonb), public.courses_terminer(uuid, uuid, timestamptz),
  public.courses_ligne_photo(uuid, text), public.courses_sortie_ticket(uuid, text),
  public.courses_stock_propositions(uuid), public.courses_stock_appliquer(uuid, boolean) from public, anon, authenticated;
grant execute on function public.courses_appliquer(jsonb), public.courses_terminer(uuid, uuid, timestamptz),
  public.courses_ligne_photo(uuid, text), public.courses_sortie_ticket(uuid, text),
  public.courses_stock_propositions(uuid), public.courses_stock_appliquer(uuid, boolean) to authenticated;
