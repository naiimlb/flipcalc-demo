-- =============================================================================================
--  ÉTAPE 6 — HORAIRES, RELÈVE, FUSEAU ET CATÉGORIES LUS DEPUIS LA FICHE DU RESTO
--  (à coller APRÈS 2026-12-10_marque.sql ; rejouable sans risque)
--
--  Avant : 11h → 2h, premières tâches à 10h30, relève 18h00 ou 18h30, heure de Paris et les 5 catégories étaient
--  écrits dans les fonctions. Maintenant, chaque calcul lit la fiche du resto (table restaurants) :
--    fuseau, ouverture_min, fin_service_min (avant l'ouverture = le lendemain), prep_min, releve_min, categories.
--  #hb garde exactement ses valeurs (11h → 2h, 10h30, relève actuelle, Europe/Paris, 5 catégories) : rien ne change pour lui.
-- =============================================================================================

-- ------------------------------------------------------------- 1) lire la fiche (valeurs #hb par défaut) ---
create or replace function public.resto_tz(p_resto uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select fuseau from public.restaurants where id = p_resto), 'Europe/Paris');
$$;
create or replace function public.resto_open(p_resto uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select ouverture_min from public.restaurants where id = p_resto), 660)::int;
$$;
create or replace function public.resto_prep(p_resto uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select prep_min from public.restaurants where id = p_resto), 630)::int;
$$;
-- Fin du service en « minutes étendues » : après minuit = + 24 h (11h → 2h : 1560).
create or replace function public.resto_end_ext(p_resto uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when r.fin < r.ouv then r.fin + 1440 else r.fin end
    from (select coalesce((select fin_service_min from public.restaurants where id = p_resto), 120)::int as fin,
                 coalesce((select ouverture_min from public.restaurants where id = p_resto), 660)::int as ouv) r;
$$;
-- Heure d'une tâche en minutes étendues POUR CE RESTO (seulement si son service passe minuit).
create or replace function public.time_key_resto(p_resto uuid, p_time text) returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.resto_end_ext(p_resto) >= 1440
               and split_part(p_time, ':', 1)::int * 60 + split_part(p_time, ':', 2)::int < public.resto_end_ext(p_resto) - 1440
              then split_part(p_time, ':', 1)::int * 60 + split_part(p_time, ':', 2)::int + 1440
              else split_part(p_time, ':', 1)::int * 60 + split_part(p_time, ':', 2)::int end;
$$;
-- Journée de service d'un instant, à l'heure du resto (avant la fin d'un service qui passe minuit : la veille).
create or replace function public.service_date_of(p_resto uuid, p_at timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select case when public.resto_end_ext(p_resto) >= 1440
               and extract(hour from l.t)::int * 60 + extract(minute from l.t)::int < public.resto_end_ext(p_resto) - 1440
              then l.t::date - 1 else l.t::date end
    from (select p_at at time zone public.resto_tz(p_resto) as t) l;
$$;
-- Journée de service en cours, dans MON resto (sans resto, ou pour le planificateur : heures de #hb).
create or replace function public.current_service_date() returns date
language sql stable security definer set search_path = '' as $$
  select public.service_date_of(public.current_resto(), now());
$$;

-- Fin d'une équipe dans un resto (à SON heure) : Jour = relève, Soir = fin du service (le lendemain s'il passe minuit).
create or replace function public.team_end_at(p_resto uuid, p_date date, p_team text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select (p_date::timestamp + make_interval(mins => case when p_team = 'jour' then public.handover_of(p_resto) else public.resto_end_ext(p_resto) end))
         at time zone public.resto_tz(p_resto);
$$;

-- Relève : au quart d'heure, au moins 1 h après l'ouverture et 1 h avant la fin du service du resto.
create or replace function public.set_handover(p_min integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_min is null or p_min % 15 <> 0 or p_min < public.resto_open(v_resto) + 60 or p_min > least(1425, public.resto_end_ext(v_resto) - 60) then
    raise exception 'relève invalide' using errcode = '22023';
  end if;
  update public.restaurants set releve_min = p_min, updated_at = now() where id = v_resto;
end;
$$;

-- L'ancienne colonne settings.handover_min (plus écrite par l'app) n'est plus limitée à 18h00 / 18h30 : une heure de la journée.
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.settings'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%handover_min%' loop
    execute format('alter table public.settings drop constraint %I', c.conname);
  end loop;
  alter table public.settings add constraint settings_handover_min_range check (handover_min between 0 and 1439);
end $$;

-- ------------------------------------------------------- 2) la fiche elle-même : des valeurs toujours sûres ---
-- Fuseau connu, premières tâches au plus tard à l'ouverture, relève pendant le service, au moins 1 h de service,
-- catégories propres (sans doublon ni vide, 24 caractères au plus, 20 au plus, « Autre » toujours en dernier).
create or replace function public.restaurants_check_horaires() returns trigger
language plpgsql set search_path = '' as $$
declare v_end integer; v_cats text[] := '{}'; c text;
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.fuseau) then
    raise exception 'fuseau inconnu : %', new.fuseau using errcode = '22023';
  end if;
  v_end := case when new.fin_service_min < new.ouverture_min then new.fin_service_min + 1440 else new.fin_service_min end;
  if v_end - new.ouverture_min < 60 then raise exception 'service trop court (1 h au moins)' using errcode = '22023'; end if;
  if new.prep_min > new.ouverture_min then raise exception 'les premières tâches doivent être avant l''ouverture' using errcode = '22023'; end if;
  if new.releve_min <= new.ouverture_min or new.releve_min >= v_end then raise exception 'la relève doit tomber pendant le service' using errcode = '22023'; end if;
  foreach c in array coalesce(new.categories, '{}') loop
    c := left(btrim(c), 24);
    if c <> '' and c <> 'Autre' and not (c = any (v_cats)) and cardinality(v_cats) < 20 then v_cats := v_cats || c; end if;
  end loop;
  new.categories := v_cats || 'Autre'::text;
  return new;
end;
$$;
drop trigger if exists restaurants_zz_horaires on public.restaurants;
create trigger restaurants_zz_horaires before insert or update of fuseau, ouverture_min, fin_service_min, prep_min, releve_min, categories on public.restaurants
  for each row execute function public.restaurants_check_horaires();

-- --------------------------------------------------------- 3) catégories des tâches : celles du resto ---
-- La liste fixe (Caisse, Salle, Stock, Hygiène, Autre) devient la liste de la fiche. Une tâche qui garde une catégorie
-- retirée depuis reste valable tant qu'on ne change pas sa catégorie.
alter table public.tasks drop constraint if exists tasks_category_check;
create or replace function public.tasks_check_category() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.category is not distinct from old.category then return new; end if;
  if new.category is null or length(new.category) > 24 then raise exception 'catégorie invalide' using errcode = '23514'; end if;
  if new.category = 'Autre' then return new; end if;
  if not exists (select 1 from public.restaurants r where r.id = new.restaurant_id and new.category = any (r.categories))
     and not (new.restaurant_id is null and new.category in ('Caisse', 'Salle', 'Stock', 'Hygiène')) then
    raise exception 'catégorie inconnue pour ce resto : %', new.category using errcode = '23514';
  end if;
  return new;
end;
$$;
-- (nommé pour passer APRÈS tasks_set_resto, qui pose le resto : les triggers s'exécutent par ordre alphabétique)
drop trigger if exists tasks_zz_category on public.tasks;
create trigger tasks_zz_category before insert or update of category on public.tasks
  for each row execute function public.tasks_check_category();

-- ------------------------------------------------- 4) fonctions qui avaient les heures de #hb en dur ---
create or replace function public.transfer_respond(p_id uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t record;
  v_taker uuid;
  v_name text;
  v_start timestamptz;
  v_at timestamptz;
  v_handover integer;
begin
  select * into t from public.task_transfers where id = p_id and to_user = me for update;
  if not found then raise exception 'non autorisé' using errcode = '42501'; end if;
  if t.status <> 'pending' then
    if t.status = 'closed' then
      select p.prenom into v_name from public.task_transfers x join public.profiles p on p.id = x.to_user where x.group_id = t.group_id and x.status = 'accepted' limit 1;
      return jsonb_build_object('ok', false, 'taken_by', coalesce(v_name, 'Un collègue'));
    end if;
    return jsonb_build_object('ok', false, 'state', t.status);
  end if;

  if p_accept then
    perform 1 from public.task_transfers where group_id = t.group_id for update;
    select to_user into v_taker from public.task_transfers where group_id = t.group_id and status = 'accepted' limit 1;
    if v_taker is not null then
      update public.task_transfers set status = 'closed', responded_at = now() where id = t.id;
      select prenom into v_name from public.profiles where id = v_taker;
      return jsonb_build_object('ok', false, 'taken_by', v_name);
    end if;
    update public.task_transfers set status = 'accepted', responded_at = now() where id = t.id;
    update public.task_transfers set status = 'closed', responded_at = now() where group_id = t.group_id and id <> t.id and status = 'pending';
    perform public.log_event(t.task_id, me, t.target_date, 'transfer_accepted', me, (select prenom from public.profiles where id = t.from_user));
    -- un rappel part au début de son équipe (ou tout de suite si elle a déjà commencé)
    v_handover := public.handover_of(t.restaurant_id);
    v_start := ((t.target_date::timestamp + make_interval(mins => case when t.target_team = 'jour' then public.resto_open(t.restaurant_id) else v_handover end))
                at time zone public.resto_tz(t.restaurant_id));
    v_at := date_trunc('minute', greatest(now(), v_start));
    insert into public.task_occurrences (task_id, user_id, slot_at, service_date, status, postponed_until, reason)
      values (t.task_id, me, v_at, t.target_date, 'postponed', v_at, 'transfer')
      on conflict (task_id, user_id, slot_at) do update set status = 'postponed', postponed_until = excluded.postponed_until, reason = 'transfer', updated_at = now();
  else
    update public.task_transfers set status = 'declined', responded_at = now() where id = t.id;
    perform public.log_event(t.task_id, me, t.target_date, 'transfer_declined', me);
    perform public.transfer_finalize(t.group_id, 'declined');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.push_tick_data(p_secret text, p_dates date[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uids uuid[]; v_handover integer := public.get_handover();
begin
  perform public.push_assert(p_secret);
  select array_agg(distinct user_id) into uids from public.push_subscriptions;
  uids := coalesce(uids, '{}');
  return jsonb_build_object(
    'handover', v_handover,
    'subs', coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth_key', auth_key)) from public.push_subscriptions), '[]'::jsonb),
    'restaurants', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'handover', r.releve_min, 'fuseau', r.fuseau, 'ouverture_min', r.ouverture_min, 'fin_service_min', r.fin_service_min, 'prep_min', r.prep_min)) from public.restaurants r where r.actif), '[]'::jsonb),
    'settings', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', st.user_id, 'notify', st.notify, 'schedule', st.schedule, 'handover_min', public.handover_of(pr.restaurant_id), 'bilan_lead_min', st.bilan_lead_min,
               'restaurant_id', pr.restaurant_id,
               'role', pr.role, 'manager_notify', st.manager_notify,
               'plan_days', coalesce((select jsonb_object_agg(d.service_date::text, d.team) from public.planning_days d where d.user_id = st.user_id and d.service_date = any (p_dates) and d.restaurant_id = pr.restaurant_id), '{}'::jsonb)))
        from public.settings st join public.profiles pr on pr.id = st.user_id where st.user_id = any (uids)
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg((to_jsonb(t) - 'created_at') || jsonb_build_object('for_user', u.uid, 'shared', false))
        from unnest(uids) as u(uid)
        join public.profiles pr on pr.id = u.uid and pr.restaurant_id is not null and public.role_of(u.uid) in ('caissier', 'responsable')
        join public.tasks t on t.restaurant_id = pr.restaurant_id and not t.paused and not t.is_test and not t.archived and (t.target_user is null or t.target_user = u.uid)
    ), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(jsonb_build_object('task_id', d.task_id, 'service_date', d.service_date, 'user_id', d.user_id)) from public.task_done d where d.user_id = any (uids) and d.service_date = any (p_dates)), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'service_date', service_date, 'user_id', user_id)) from public.task_claims where service_date = any (p_dates)), '[]'::jsonb),
    'outcomes', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'service_date', service_date, 'user_id', user_id, 'status', status)) from public.task_outcomes where user_id = any (uids) and service_date = any (p_dates)), '[]'::jsonb),
    'transfers_in', coalesce((
      select jsonb_agg((to_jsonb(t) - 'created_at') || jsonb_build_object('for_user', x.to_user, 'target_date', x.target_date))
        from public.task_transfers x join public.tasks t on t.id = x.task_id
       where x.status = 'accepted' and not t.is_test and x.to_user = any (uids) and t.restaurant_id = public.resto_of(x.to_user) and x.target_date = any (p_dates)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.missed_summary_resto(p_date date, p_team text, p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_handover integer := public.handover_of(p_resto); v_from integer; v_to integer; v_letter text := case p_team when 'jour' then 'J' else 'S' end; r record; v_lines jsonb := '[]'::jsonb; v_total integer := 0;
begin
  v_from := case p_team when 'jour' then public.resto_prep(p_resto) else v_handover end;
  v_to := case p_team when 'jour' then v_handover else public.resto_end_ext(p_resto) - 1 end;
  for r in
    select c.prenom, count(*)::int as n
      from public.tasks t
      join public.profiles c on c.restaurant_id = p_resto and public.role_of(c.id) in ('caissier', 'responsable') and public.plan_letter(c.id, p_date) = v_letter
      cross join lateral (select public.occ_status(c.id, t.id, p_date) ->> 'status' as st) s
     where t.restaurant_id = p_resto and not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
       and (t.no_time or public.time_key_resto(p_resto, t.at_time) between v_from and v_to)
       and s.st in ('todo', 'seen', 'postponed')
       and not exists (select 1 from public.task_claims k where k.task_id = t.id and k.service_date = p_date and k.user_id <> c.id)
     group by c.prenom order by c.prenom
  loop
    v_lines := v_lines || jsonb_build_object('prenom', r.prenom, 'count', r.n);
    v_total := v_total + r.n;
  end loop;
  return jsonb_build_object('total', v_total, 'lines', v_lines);
end;
$$;

create or replace function public.push_close_services_resto(p_secret text, p_date date, p_team text, p_resto uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_handover integer;
  v_from integer; v_to integer; v_letter text; w record; c record; n integer := 0; k integer;
begin
  perform public.push_assert(p_secret);
  if p_team not in ('jour', 'soir') then raise exception 'équipe invalide' using errcode = '22023'; end if;
  v_letter := case p_team when 'jour' then 'J' else 'S' end;
  for w in select p.id, p.restaurant_id from public.profiles p
            where p.restaurant_id is not null and (p_resto is null or p.restaurant_id = p_resto)
              and public.role_of(p.id) in ('caissier', 'responsable') and public.plan_letter(p.id, p_date) = v_letter loop
    v_handover := public.handover_of(w.restaurant_id);
    v_from := case p_team when 'jour' then public.resto_prep(w.restaurant_id) else v_handover end;
    v_to := case p_team when 'jour' then v_handover else public.resto_end_ext(w.restaurant_id) - 1 end;
    select count(*)::int as total,
           count(*) filter (where x.st = 'done')::int as done,
           count(*) filter (where x.st in ('todo', 'seen', 'postponed'))::int as missed,
           count(*) filter (where x.st = 'declined')::int as declined,
           count(*) filter (where x.st = 'handed')::int as handed,
           count(*) filter (where x.st = 'abandoned')::int as abandoned,
           coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'time', x.at_time) order by public.time_key_resto(w.restaurant_id, x.at_time)) filter (where x.st in ('todo', 'seen', 'postponed')), '[]'::jsonb) as missed_tasks
      into c
      from (
        select t.id, t.title, t.at_time, public.occ_status(w.id, t.id, p_date) ->> 'status' as st
          from public.tasks t
         where t.restaurant_id = w.restaurant_id and not t.archived and not t.is_test and public.receives_task(w.id, t.id, p_date)
           and (t.no_time or public.time_key_resto(w.restaurant_id, t.at_time) between v_from and v_to)
           and not exists (select 1 from public.task_claims k where k.task_id = t.id and k.service_date = p_date and k.user_id <> w.id)
      ) x;
    insert into public.service_closures (user_id, service_date, team, total, done, missed, declined, handed, abandoned, missed_tasks)
      values (w.id, p_date, p_team, c.total, c.done, c.missed, c.declined, c.handed, c.abandoned, c.missed_tasks)
      on conflict (user_id, service_date, team) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end;
$$;
revoke all on function public.resto_tz(uuid), public.resto_open(uuid), public.resto_prep(uuid), public.resto_end_ext(uuid), public.time_key_resto(uuid, text),
  public.service_date_of(uuid, timestamptz), public.restaurants_check_horaires(), public.tasks_check_category() from public, anon;
grant execute on function public.resto_tz(uuid), public.resto_open(uuid), public.resto_prep(uuid), public.resto_end_ext(uuid), public.time_key_resto(uuid, text),
  public.service_date_of(uuid, timestamptz) to authenticated;
grant execute on function public.current_service_date() to authenticated;
