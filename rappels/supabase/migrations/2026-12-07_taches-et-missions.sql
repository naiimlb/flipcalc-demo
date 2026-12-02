-- Tâches « Dans la journée » + Missions (rappels quotidiens sans case à cocher).
-- À coller dans Supabase (SQL Editor) puis « Run ». Rejouable sans risque. Ne supprime AUCUNE donnée.

-- =============================================================================
--  TÂCHES « DANS LA JOURNÉE » + MISSIONS
--  Tâches : heure précise OU sans heure ; rappels réglables (intervalle, fin facultative, nombre maximum).
--  Missions : routines quotidiennes SANS case à cocher, SANS statut, SANS relance, SANS bilan : rien qu'un rappel par notification.
--  Droits : seul le RESPONSABLE crée / modifie / met en pause / supprime (tâches ET missions).
-- =============================================================================

-- 1) Tâches : « Dans la journée » (no_time), heure de début des rappels, nombre maximum de rappels.
--    Sans heure : at_time garde une heure de repère (celle du début des rappels, sinon 11:00) ; elle ne sert qu'au tri.
alter table public.tasks add column if not exists no_time boolean not null default false;
alter table public.tasks add column if not exists remind_from text check (remind_from is null or remind_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
alter table public.tasks add column if not exists max_reminders smallint check (max_reminders is null or max_reminders between 1 and 100);
-- La fin des rappels devient facultative (sans elle : jusqu'à la fin de l'équipe).
alter table public.tasks drop constraint if exists tasks_repeat_needs_end;
grant update (no_time, remind_from, max_reminders) on public.tasks to authenticated;

-- 2) Missions (rappels quotidiens). days : 0 = lundi … 6 = dimanche. Deux modes :
--    'times'    → à des heures fixes (times : « 12:00 », « 15:00 »…)
--    'interval' → toutes les every_min minutes de start_time à end_time
create or replace function public.valid_times(p_times text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(x ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'), true) from unnest(p_times) as x;
$$;

create table if not exists public.missions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,      -- le responsable qui l'a créée
  title       text not null check (length(btrim(title)) between 1 and 80),
  description text check (description is null or length(description) <= 300),   -- consignes
  days        smallint[] not null check (cardinality(days) between 1 and 7 and days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  team        text not null default 'both' check (team in ('jour', 'soir', 'both')),
  mode        text not null check (mode in ('times', 'interval')),
  times       text[] not null default '{}' check (cardinality(times) <= 12 and public.valid_times(times)),
  every_min   smallint check (every_min is null or every_min between 5 and 720),
  start_time  text check (start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time    text check (end_time is null or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  paused      boolean not null default false,                                   -- en pause : plus de rappel, rien n'est supprimé
  is_test     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint missions_times_needed check (mode <> 'times' or cardinality(times) >= 1),
  constraint missions_interval_needed check (mode <> 'interval' or (every_min is not null and start_time is not null and end_time is not null))
);

-- 3) Verrou anti-doublon : un rappel de mission ne part qu'UNE fois par personne, mission, journée et créneau.
--    Aucune politique : la table n'est lisible que par le planificateur (fonctions push_*).
create table if not exists public.mission_sends (
  mission_id   uuid not null references public.missions (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  service_date date not null,
  slot_at      timestamptz not null,
  sent_at      timestamptz not null default now(),
  primary key (mission_id, user_id, service_date, slot_at)
);
create index if not exists mission_sends_sent_idx on public.mission_sends (sent_at);

alter table public.missions      enable row level security;
alter table public.mission_sends enable row level security;

-- 4) Droits. Lecture : le responsable voit tout ; un caissier voit les missions de SON équipe d'après SON planning
--    (jamais celles d'un mode test). Écriture : le responsable seulement.
drop policy if exists missions_select on public.missions;
create policy missions_select on public.missions for select to authenticated
  using (
    public.is_manager()
    or (
      not is_test
      and case team
            when 'jour' then public.plan_has(auth.uid(), 'J')
            when 'soir' then public.plan_has(auth.uid(), 'S')
            else public.plan_has(auth.uid(), 'J') or public.plan_has(auth.uid(), 'S')
          end
    )
  );
drop policy if exists missions_insert on public.missions;
create policy missions_insert on public.missions for insert to authenticated
  with check (public.is_manager() and user_id = auth.uid());
drop policy if exists missions_update on public.missions;
create policy missions_update on public.missions for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
drop policy if exists missions_delete on public.missions;
create policy missions_delete on public.missions for delete to authenticated
  using (public.is_manager());

revoke all on public.missions, public.mission_sends from public, anon, authenticated;
grant select, insert, delete on public.missions to authenticated;
grant update (title, description, days, team, mode, times, every_min, start_time, end_time, paused, updated_at) on public.missions to authenticated;

-- 5) Planificateur : les missions actives + le verrou. Protégés par le secret partagé (comme les autres fonctions push_*).
create or replace function public.push_missions(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  delete from public.mission_sends where sent_at < now() - interval '4 days';   -- les verrous de plus de 4 jours ne servent plus
  return coalesce((select jsonb_agg(to_jsonb(m)) from public.missions m where not m.paused and not m.is_test), '[]'::jsonb);
end;
$$;

create or replace function public.push_mission_claim(p_secret text, p_user uuid, p_mission uuid, p_date date, p_slot timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.push_assert(p_secret);
  insert into public.mission_sends (mission_id, user_id, service_date, slot_at) values (p_mission, p_user, p_date, p_slot)
    on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;   -- true : premier à réserver ce créneau, il peut envoyer
end;
$$;
revoke all on function public.push_missions(text), public.push_mission_claim(text, uuid, uuid, date, timestamptz) from public;
grant execute on function public.push_missions(text), public.push_mission_claim(text, uuid, uuid, date, timestamptz) to anon, authenticated;
revoke all on function public.valid_times(text[]) from public, anon;
grant execute on function public.valid_times(text[]) to authenticated;

-- 6) Le bilan et le résumé de fin d'équipe comptent aussi les tâches « Dans la journée » (sans heure) : elles n'ont pas de plage horaire.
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
       and (t.no_time or public.time_key(t.at_time) between v_from and v_to)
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
           and (t.no_time or public.time_key(t.at_time) between v_from and v_to)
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
