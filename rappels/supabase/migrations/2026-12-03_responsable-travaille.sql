-- =============================================================================
--  Le RESPONSABLE travaille aussi en salle (il est aussi caissier) : il a son planning, reçoit les tâches de son équipe
--  (rappels, Fait / Plus tard / Refuser, bilan), apparaît dans le suivi du service et dans le planning de l'équipe.
--  À coller dans Supabase → SQL Editor → New query → Run. Idempotente, ne supprime rien. Prérequis : 2026-12-01_roles-planning.sql.
-- =============================================================================

create or replace function public.is_worker(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = uid and role in ('caissier', 'responsable'));
$$;

create or replace function public.next_team_members(p_date date, p_team text) returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom
    from public.profiles p
   where auth.uid() is not null and p.role in ('caissier', 'responsable') and p.id <> auth.uid()
     and public.plan_letter(p.id, p_date) = case p_team when 'jour' then 'J' when 'soir' then 'S' else '?' end
   order by p.prenom;
$$;

create or replace function public.receives_task(p_user uuid, p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_worker(p_user) and public.task_applies_on(p_task, p_date)
     and exists (
       select 1 from public.tasks t
        where t.id = p_task and not t.is_test and (t.target_user is null or t.target_user = p_user)
          and case public.plan_letter(p_user, p_date)
                when 'J' then t.team in ('jour', 'both')
                when 'S' then t.team in ('soir', 'both')
                else false end
     );
$$;

create or replace function public.service_overview(p_date date)
returns table (task_id uuid, title text, at_time text, team text, share_mode text, user_id uuid, prenom text, letter text, status text, reason text, handed_to text, postponed_until timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select t.id, t.title, t.at_time, t.team, t.share_mode, c.id, c.prenom, public.plan_letter(c.id, p_date),
           s.v ->> 'status', s.v ->> 'reason', s.v ->> 'handed_to', (s.v ->> 'postponed_until')::timestamptz, (s.v ->> 'last_at')::timestamptz
      from public.tasks t
      join public.profiles c on c.role in ('caissier', 'responsable')
      cross join lateral (select public.occ_status(c.id, t.id, p_date) as v) s
     where not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
     order by t.at_time, t.title, c.prenom;
end;
$$;

create or replace function public.team_planning(p_from date, p_days integer default 7)
returns table (user_id uuid, prenom text, service_date date, team text, is_exception boolean, week_filled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select c.id, c.prenom, d::date, public.plan_letter(c.id, d::date),
           exists (select 1 from public.planning_days x where x.user_id = c.id and x.service_date = d::date),
           (select s.schedule is not null from public.settings s where s.user_id = c.id)
      from public.profiles c
      cross join generate_series(p_from, p_from + least(greatest(p_days, 1), 42) - 1, interval '1 day') d
     where c.role in ('caissier', 'responsable')
     order by c.prenom, d;
end;
$$;

create or replace function public.planning_set_day(p_user uuid, p_date date, p_team text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if not public.is_worker(p_user) then raise exception 'caissier invalide' using errcode = '22023'; end if;
  if p_team is null then
    delete from public.planning_days where user_id = p_user and service_date = p_date;
  else
    if p_team not in ('J', 'S', 'R') then raise exception 'équipe invalide' using errcode = '22023'; end if;
    insert into public.planning_days (user_id, service_date, team, updated_by) values (p_user, p_date, p_team, auth.uid())
      on conflict (user_id, service_date) do update set team = excluded.team, frozen = false, updated_by = excluded.updated_by, updated_at = now();
  end if;
end;
$$;

create or replace function public.planning_set_week(p_user uuid, p_schedule text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if not public.is_worker(p_user) then raise exception 'caissier invalide' using errcode = '22023'; end if;
  if p_schedule is not null and p_schedule !~ '^[JSR-]{7}$' then raise exception 'planning invalide' using errcode = '22023'; end if;
  update public.settings set schedule = nullif(p_schedule, '-------'), updated_at = now() where user_id = p_user;
end;
$$;

create or replace function public.transfer_send(p_task uuid, p_date date, p_to uuid[], p_target_date date, p_target_team text, p_message text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_group uuid := gen_random_uuid();
  v_msg text := nullif(left(btrim(coalesce(p_message, '')), 140), '');
  v_ids uuid[];
  v_whole boolean;
  v_test boolean;
  v_timeout integer := coalesce((select value from public.app_config where key = 'transfer_timeout_min'), 60);
  v_me_name text;
  r uuid;
begin
  if me is null or not public.can_act_on_task_date(p_task, p_date) then raise exception 'non autorisé' using errcode = '42501'; end if;
  if p_target_team not in ('jour', 'soir') then raise exception 'équipe invalide' using errcode = '22023'; end if;
  if p_target_date < p_date or p_target_date > p_date + 1 then raise exception 'date invalide' using errcode = '22023'; end if;
  if exists (select 1 from public.task_done where task_id = p_task and user_id = me and service_date = p_date) then
    raise exception 'tâche déjà faite' using errcode = '22023';
  end if;
  if exists (select 1 from public.task_transfers where task_id = p_task and from_user = me and service_date = p_date and status in ('pending', 'accepted')) then
    raise exception 'déjà transmise' using errcode = '22023';
  end if;
  select is_test into v_test from public.tasks where id = p_task;
  v_whole := p_to is null or cardinality(p_to) = 0;
  if v_whole then
    select array_agg(id) into v_ids from public.next_team_members(p_target_date, p_target_team) m where not v_test or m.id = public.test_user_id();
    if v_ids is null then raise exception 'personne dans la prochaine équipe' using errcode = 'P0001'; end if;
  else
    v_ids := array(select distinct x from unnest(p_to) x);
    if cardinality(v_ids) > 20 or exists (select 1 from unnest(v_ids) x where x = me or not public.is_worker(x)) then
      raise exception 'collègue invalide' using errcode = '22023';
    end if;
    if v_test and exists (select 1 from unnest(v_ids) x where x is distinct from public.test_user_id()) then
      raise exception 'tâche de test : seulement le compte de test' using errcode = '42501';
    end if;
  end if;
  select prenom into v_me_name from public.profiles where id = me;

  foreach r in array v_ids loop
    insert into public.task_transfers (group_id, task_id, service_date, target_date, target_team, from_user, to_user, whole_team, message, expires_at)
      values (v_group, p_task, p_date, p_target_date, p_target_team, me, r, v_whole, v_msg, now() + make_interval(mins => v_timeout));
    insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail, is_test) values (r, 'transfer', p_task, p_target_date, v_me_name, v_msg, v_test);
  end loop;

  insert into public.task_outcomes (task_id, user_id, service_date, status) values (p_task, me, p_date, 'handed')
    on conflict (task_id, user_id, service_date) do update set status = 'handed', reason = null, updated_at = now();
  update public.task_occurrences set status = 'dropped', reason = 'handed', updated_at = now()
   where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'taken', 'postponed');
  perform public.log_event(p_task, me, p_date, 'handed', me, v_msg);
  return jsonb_build_object('ok', true, 'count', cardinality(v_ids), 'whole_team', v_whole);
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
    'settings', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', st.user_id, 'notify', st.notify, 'schedule', st.schedule, 'handover_min', v_handover, 'bilan_lead_min', st.bilan_lead_min,
               'role', pr.role, 'manager_notify', st.manager_notify,
               'plan_days', coalesce((select jsonb_object_agg(d.service_date::text, d.team) from public.planning_days d where d.user_id = st.user_id and d.service_date = any (p_dates)), '{}'::jsonb)))
        from public.settings st join public.profiles pr on pr.id = st.user_id where st.user_id = any (uids)
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg((to_jsonb(t) - 'created_at') || jsonb_build_object('for_user', u.uid, 'shared', false))
        from unnest(uids) as u(uid)
        join public.profiles pr on pr.id = u.uid and pr.role in ('caissier', 'responsable')
        join public.tasks t on not t.paused and not t.is_test and not t.archived and (t.target_user is null or t.target_user = u.uid)
    ), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(jsonb_build_object('task_id', d.task_id, 'service_date', d.service_date, 'user_id', d.user_id)) from public.task_done d where d.user_id = any (uids) and d.service_date = any (p_dates)), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'service_date', service_date, 'user_id', user_id)) from public.task_claims where service_date = any (p_dates)), '[]'::jsonb),
    'outcomes', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'service_date', service_date, 'user_id', user_id, 'status', status)) from public.task_outcomes where user_id = any (uids) and service_date = any (p_dates)), '[]'::jsonb),
    'transfers_in', coalesce((
      select jsonb_agg((to_jsonb(t) - 'created_at') || jsonb_build_object('for_user', x.to_user, 'target_date', x.target_date))
        from public.task_transfers x join public.tasks t on t.id = x.task_id
       where x.status = 'accepted' and not t.is_test and x.to_user = any (uids) and x.target_date = any (p_dates)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.notices_run(p_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_shares jsonb; v_claims jsonb; v_outbox jsonb;
begin
  perform public.transfer_sweep();

  with upd as (
    update public.task_shares s set notified_at = now()
     where s.notified_at is null and s.status = 'pending'
       and (select t.is_test from public.tasks t where t.id = s.task_id) = p_test
    returning s.task_id, s.recipient_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.recipient_id, 'task_id', u.task_id, 'title', t.title, 'owner_prenom', p.prenom,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.recipient_id))), '[]'::jsonb)
    into v_shares from upd u join public.tasks t on t.id = u.task_id join public.profiles p on p.id = t.user_id;

  -- « Prénom s'en occupe » : prévient les AUTRES caissiers qui reçoivent la tâche ce jour-là (jamais le responsable)
  with upd as (
    update public.task_claims c set notified_at = now()
     where c.notified_at is null and (select t.is_test from public.tasks t where t.id = c.task_id) = p_test
    returning c.task_id, c.service_date, c.user_id
  ), parts as (
    select u.task_id, u.service_date, u.user_id as claimer, p.id as pid
      from upd u join public.profiles p on p.role in ('caissier', 'responsable') and p.id <> u.user_id and public.receives_task(p.id, u.task_id, u.service_date)
    union
    select u.task_id, u.service_date, u.user_id, s.recipient_id from upd u join public.task_shares s on s.task_id = u.task_id and s.status = 'accepted' and s.recipient_id <> u.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.pid, 'task_id', x.task_id, 'service_date', x.service_date, 'title', t.title, 'claimer_prenom', p.prenom,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = x.pid))), '[]'::jsonb)
    into v_claims from parts x join public.tasks t on t.id = x.task_id join public.profiles p on p.id = x.claimer;

  with upd as (
    update public.push_outbox b set sent_at = now()
     where b.sent_at is null and b.is_test = p_test
    returning b.id, b.user_id, b.kind, b.task_id, b.service_date, b.who, b.detail
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'user_id', u.user_id, 'kind', u.kind, 'task_id', u.task_id, 'service_date', u.service_date, 'title', t.title, 'who', u.who, 'detail', u.detail,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id)) order by u.id), '[]'::jsonb)
    into v_outbox from upd u left join public.tasks t on t.id = u.task_id;

  return jsonb_build_object('shares', v_shares, 'claims', v_claims, 'outbox', v_outbox);
end;
$$;

create or replace function public.missed_summary(p_date date, p_team text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_handover integer := public.get_handover(); v_from integer; v_to integer; v_letter text := case p_team when 'jour' then 'J' else 'S' end; r record; v_lines jsonb := '[]'::jsonb; v_total integer := 0;
begin
  v_from := case p_team when 'jour' then 630 else v_handover end;
  v_to := case p_team when 'jour' then v_handover else 1559 end;
  for r in
    select c.prenom, count(*)::int as n
      from public.tasks t
      join public.profiles c on c.role in ('caissier', 'responsable') and public.plan_letter(c.id, p_date) = v_letter
      cross join lateral (select public.occ_status(c.id, t.id, p_date) ->> 'status' as st) s
     where not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
       and public.time_key(t.at_time) between v_from and v_to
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

revoke all on function public.is_worker(uuid) from public, anon;
grant execute on function public.is_worker(uuid) to authenticated;
revoke all on function public.next_team_members(date, text), public.receives_task(uuid, uuid, date), public.service_overview(date), public.team_planning(date, integer),
  public.planning_set_day(uuid, date, text), public.planning_set_week(uuid, text), public.transfer_send(uuid, date, uuid[], date, text, text) from public, anon;
grant execute on function public.next_team_members(date, text), public.receives_task(uuid, uuid, date), public.service_overview(date), public.team_planning(date, integer),
  public.planning_set_day(uuid, date, text), public.planning_set_week(uuid, text), public.transfer_send(uuid, date, uuid[], date, text, text) to authenticated;
revoke all on function public.push_tick_data(text, date[]) from public;
grant execute on function public.push_tick_data(text, date[]) to anon, authenticated;
revoke all on function public.missed_summary(date, text) from public, anon, authenticated;
