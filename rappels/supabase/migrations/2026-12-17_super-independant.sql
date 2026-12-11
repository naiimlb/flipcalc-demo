-- =============================================================================
--  SUPER ADMIN : totalement indépendant des restos. #hb n'est plus un resto « à part » :
--  il se suspend, va à la corbeille, se restaure et se purge comme les autres (mêmes confirmations ; la purge exige le nom exact).
--  Le drapeau restaurants.par_defaut reste INTERNE (inscription libre, marque de la page de connexion) et n'est plus montré au super admin.
--  Rejouable sans danger.
-- =============================================================================
drop trigger if exists restaurants_pas_hb on public.restaurants;
drop function if exists public.restaurants_pas_hb();

create or replace function public.restaurants_etat() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.supprime_le is not null then new.actif := false; end if;
  if new.suspendu_le is not null then new.actif := false; end if;
  return new;
end;
$$;

create or replace function public.super_restos_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs,
      'actif', r.actif, 'created_at', r.created_at, 'suspendu_le', r.suspendu_le, 'supprime_le', r.supprime_le,
      'statut', case when r.supprime_le is not null then 'corbeille' when r.actif then 'actif' else 'suspendu' end,
      'jours_corbeille', case when r.supprime_le is not null then floor(extract(epoch from now() - r.supprime_le) / 86400)::int end,
      'nb_membres', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif),
      'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif and m.role = 'responsable'))
      order by r.supprime_le is not null, r.created_at) from public.restaurants r), '[]'::jsonb);
end;
$$;

create or replace function public.super_resto_supprimer(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.supprime_le is not null then raise exception 'déjà à la corbeille' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  update public.restaurants set supprime_le = now(), actif = false where id = p_resto;
  perform public.super_log('resto_supprime', p_resto, jsonb_build_object('nom', r.nom, 'slug', r.slug));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

create or replace function public.super_resto_purger(p_resto uuid, p_confirmation text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants; v_membres integer; v_taches integer;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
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

revoke all on function public.restaurants_etat(), public.super_restos_list(), public.super_resto_supprimer(uuid), public.super_resto_purger(uuid, text) from public, anon, authenticated;
grant execute on function public.super_restos_list(), public.super_resto_supprimer(uuid), public.super_resto_purger(uuid, text) to authenticated;
