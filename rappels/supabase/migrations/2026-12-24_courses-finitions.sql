-- =============================================================================
--  MODULE COURSES (étape 6) : finitions.
--  - courses_magasin_rayons : l'ordre (et la liste) des rayons de CE magasin, pour que la liste suive le parcours dans le magasin.
--  - courses_journal_lire   : le journal d'actions pour le responsable (qui a ajouté, acheté, modifié, décidé), avec les prénoms.
--  Rejouable sans danger.
-- =============================================================================

-- Rayons d'un magasin, dans l'ordre du parcours : 1 à 20 rayons, 30 caractères au plus, sans doublon (casse ignorée).
create or replace function public.courses_magasin_rayons(p_id uuid, p_rayons text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); v_list text[]; v_n integer;
begin
  select coalesce(array_agg(r order by o), '{}') into v_list
    from (select btrim(regexp_replace(x, '\s+', ' ', 'g')) r, o from unnest(coalesce(p_rayons, '{}')) with ordinality as t (x, o)) q
   where r <> '';
  v_n := coalesce(array_length(v_list, 1), 0);
  if v_n not between 1 and 20 then raise exception 'entre 1 et 20 rayons' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_list) r where length(r) > 30) then raise exception 'rayon trop long' using errcode = '22023'; end if;
  if (select count(distinct lower(r)) from unnest(v_list) r) <> v_n then raise exception 'rayon en double' using errcode = '22023'; end if;
  update public.courses_magasins set rayons = v_list where id = p_id and restaurant_id = v_resto;
  if not found then raise exception 'magasin introuvable' using errcode = '42501'; end if;
  perform public.courses_log(v_resto, 'rayons_modifies', p_id, jsonb_build_object('nb', v_n));
end;
$$;

-- Le journal des courses de MON resto, le plus récent d'abord (responsable seulement).
create or replace function public.courses_journal_lire(p_limit integer default 100) returns table (at timestamptz, prenom text, action text, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant();
begin
  return query
    select j.at, p.prenom, j.action, j.details
      from public.courses_journal j left join public.profiles p on p.id = j.acteur
     where j.restaurant_id = v_resto
     order by j.at desc, j.id desc
     limit least(greatest(coalesce(p_limit, 100), 1), 300);
end;
$$;

revoke all on function public.courses_magasin_rayons(uuid, text[]), public.courses_journal_lire(integer) from public, anon, authenticated;
grant execute on function public.courses_magasin_rayons(uuid, text[]), public.courses_journal_lire(integer) to authenticated;
