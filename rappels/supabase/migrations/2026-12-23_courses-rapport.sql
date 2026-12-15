-- =============================================================================
--  MODULE COURSES (étape 5) : fin des courses et compte rendu au responsable.
--  - courses_terminer : fige le rapport (acheté / manquant / remplacé), clôt les produits achetés, garde les autres « reportés »,
--    prévient les responsables (notification). Rejouable : la même clé renvoie la même sortie, sans rien refaire.
--  - courses_decider : le responsable décide pour chaque manquant (racheter ailleurs, reporter, supprimer).
--  Lecture : tous ceux qui ont accès à Courses, dans leur resto. Aucune écriture directe.
--  Rejouable sans danger.
-- =============================================================================

create table if not exists public.courses_sorties (
  id            uuid primary key default gen_random_uuid(),
  cle           uuid unique,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  magasin_id    uuid references public.courses_magasins (id) on delete set null,
  magasin_nom   text not null,
  par           uuid references auth.users (id) on delete set null,
  par_prenom    text,
  debut         timestamptz,
  terminee_le   timestamptz not null default now(),
  rapport       jsonb not null,
  decisions     jsonb not null default '{}'::jsonb,
  a_traiter     integer not null default 0 check (a_traiter >= 0)
);
create index if not exists courses_sorties_resto_idx on public.courses_sorties (restaurant_id, terminee_le desc);
alter table public.courses_sorties enable row level security;
drop policy if exists courses_sorties_select on public.courses_sorties;
create policy courses_sorties_select on public.courses_sorties for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_peut());
revoke all on public.courses_sorties from public, anon, authenticated;
grant select on public.courses_sorties to authenticated;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'courses_lignes_sortie_fk') then
    alter table public.courses_lignes add constraint courses_lignes_sortie_fk foreign key (sortie_id) references public.courses_sorties (id) on delete set null;
  end if;
end $$;

-- Nouvelle sorte de notification : le compte rendu des courses.
alter table public.push_outbox drop constraint if exists push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in ('declined', 'transfer', 'transfer_declined', 'transfer_expired', 'planning', 'courses'));

-- Terminer les courses d'un magasin. p_cle : identifiant choisi par le téléphone (un renvoi ne crée pas une seconde sortie).
create or replace function public.courses_terminer(p_magasin uuid, p_cle uuid, p_debut timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_resto uuid := public.courses_acteur();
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
    'achetes', coalesce((select jsonb_agg(jsonb_build_object('nom', nom, 'qte', qte, 'unite', unite, 'achetee', coalesce(qte_achetee, qte), 'remplace_par', remplace_par) order by rayon, nom)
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

-- Décision du responsable sur un produit manquant : racheter ailleurs (autre magasin), reporter, supprimer.
create or replace function public.courses_decider(p_ligne uuid, p_decision text, p_magasin uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); l public.courses_lignes; s public.courses_sorties; v_vers text; v_new boolean;
begin
  if p_decision not in ('racheter', 'reporter', 'supprimer') then raise exception 'décision inconnue' using errcode = '22023'; end if;
  select * into l from public.courses_lignes where id = p_ligne and restaurant_id = v_resto and cloture_le is null and sortie_id is not null for update;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
  select * into s from public.courses_sorties where id = l.sortie_id and restaurant_id = v_resto for update;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
  v_new := not (s.decisions ? p_ligne::text);

  if p_decision = 'racheter' then
    select nom into v_vers from public.courses_magasins where id = p_magasin and restaurant_id = v_resto and not archive;
    if not found or p_magasin = l.magasin_id then raise exception 'magasin introuvable' using errcode = '42501'; end if;
    perform public.courses_ligne_deplacer(p_ligne, p_magasin);
    update public.courses_lignes set reporte = false, motif = null, updated_at = now() where id = p_ligne;
  elsif p_decision = 'supprimer' then
    delete from public.courses_lignes where id = p_ligne;
  end if;

  update public.courses_sorties
     set decisions = decisions || jsonb_build_object(p_ligne::text, jsonb_build_object('d', p_decision, 'vers', v_vers, 'le', now())),
         a_traiter = case when v_new then greatest(a_traiter - 1, 0) else a_traiter end
   where id = s.id;
  perform public.courses_log(v_resto, 'decision_' || p_decision, p_ligne, jsonb_build_object('nom', l.nom, 'vers', v_vers));
end;
$$;

revoke all on function public.courses_terminer(uuid, uuid, timestamptz), public.courses_decider(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.courses_terminer(uuid, uuid, timestamptz), public.courses_decider(uuid, text, uuid) to authenticated;
