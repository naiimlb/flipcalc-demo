-- =============================================================================
--  FIN DE SERVICE : à la fin de l'équipe de chaque personne qui travaille (caissiers ET responsable), le BILAN s'enregistre
--  tout seul (faites / non faites / refusées / transmises / abandonnées + liste des non faites). Une seule fois par personne,
--  journée et équipe. L'app affiche ensuite « Service terminé » (mode repos) jusqu'au prochain jour de travail.
--  À coller dans Supabase → SQL Editor → New query → Run. Idempotente, ne supprime rien.
--  Prérequis : 2026-12-01_roles-planning.sql et 2026-12-03_responsable-travaille.sql.
-- =============================================================================

create table if not exists public.service_closures (
  user_id      uuid not null references auth.users (id) on delete cascade,
  service_date date not null,
  team         text not null check (team in ('jour', 'soir')),
  total        integer not null default 0,
  done         integer not null default 0,
  missed       integer not null default 0,
  declined     integer not null default 0,
  handed       integer not null default 0,
  abandoned    integer not null default 0,
  missed_tasks jsonb not null default '[]'::jsonb,   -- [{ id, title, time }]
  closed_at    timestamptz not null default now(),
  primary key (user_id, service_date, team)
);
alter table public.service_closures enable row level security;
revoke all on public.service_closures from anon, authenticated;
grant select on public.service_closures to authenticated;
drop policy if exists service_closures_select on public.service_closures;
create policy service_closures_select on public.service_closures for select to authenticated
  using (user_id = auth.uid() or public.is_manager());

-- Clôture une équipe pour une journée : une ligne par personne dont le planning indique cette équipe ce jour-là.
-- Appelée par le planificateur (secret) à la fin de l'équipe ; rejouable sans risque (aucune ligne n'est écrasée).
create or replace function public.push_close_services(p_secret text, p_date date, p_team text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_handover integer := public.get_handover();
  v_from integer; v_to integer; v_letter text; w record; c record; n integer := 0; k integer;
begin
  perform public.push_assert(p_secret);
  if p_team not in ('jour', 'soir') then raise exception 'équipe invalide' using errcode = '22023'; end if;
  v_letter := case p_team when 'jour' then 'J' else 'S' end;
  v_from := case p_team when 'jour' then 630 else v_handover end;
  v_to := case p_team when 'jour' then v_handover else 1559 end;
  for w in select p.id from public.profiles p where p.role in ('caissier', 'responsable') and public.plan_letter(p.id, p_date) = v_letter loop
    select count(*)::int as total,
           count(*) filter (where x.st = 'done')::int as done,
           count(*) filter (where x.st in ('todo', 'seen', 'postponed'))::int as missed,
           count(*) filter (where x.st = 'declined')::int as declined,
           count(*) filter (where x.st = 'handed')::int as handed,
           count(*) filter (where x.st = 'abandoned')::int as abandoned,
           coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'time', x.at_time) order by public.time_key(x.at_time)) filter (where x.st in ('todo', 'seen', 'postponed')), '[]'::jsonb) as missed_tasks
      into c
      from (
        select t.id, t.title, t.at_time, public.occ_status(w.id, t.id, p_date) ->> 'status' as st
          from public.tasks t
         where not t.archived and not t.is_test and public.receives_task(w.id, t.id, p_date)
           and public.time_key(t.at_time) between v_from and v_to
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
revoke all on function public.push_close_services(text, date, text) from public;
grant execute on function public.push_close_services(text, date, text) to anon, authenticated;

-- Mes bilans enregistrés (les miens seulement).
create or replace function public.my_closures(p_since date) returns table (service_date date, team text, total integer, done integer, missed integer, declined integer, handed integer, abandoned integer, missed_tasks jsonb, closed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.service_date, c.team, c.total, c.done, c.missed, c.declined, c.handed, c.abandoned, c.missed_tasks, c.closed_at
    from public.service_closures c
   where auth.uid() is not null and c.user_id = auth.uid() and c.service_date >= p_since
   order by c.service_date desc, c.team;
$$;
revoke all on function public.my_closures(date) from public, anon;
grant execute on function public.my_closures(date) to authenticated;
