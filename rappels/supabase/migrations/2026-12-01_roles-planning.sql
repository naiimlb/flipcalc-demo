-- =============================================================================
--  Migration : seul le RESPONSABLE crée / modifie / supprime les tâches ; chaque CAISSIER remplit son planning et
--  reçoit ses tâches d'après ce planning ; suivi du service pour le responsable.
--  À coller dans Supabase → SQL Editor → New query → Run. Peut être relancée sans risque.
--  Prérequis : migrations 27/11, 28/11, 29/11 et 30/11.
--
--  ⚠️ AVANT de la lancer, donne-toi le rôle responsable (les tâches créées par des CAISSIERS sont archivées) :
--      update public.profiles set role = 'responsable' where email = 'toi@exemple.fr';
--  Aucune donnée n'est supprimée. Les tâches archivées sont listées par : supabase/migrations/2026-12-01_taches-archivees.sql
-- =============================================================================

-- ------------------------------------------------------------------ colonnes ---
alter table public.tasks add column if not exists archived boolean not null default false;     -- ancienne tâche de caissier : invisible
alter table public.tasks add column if not exists target_user uuid references auth.users (id) on delete set null;  -- cibler UN caissier
create index if not exists tasks_archived_idx on public.tasks (archived) where archived;
create index if not exists tasks_target_idx on public.tasks (target_user) where target_user is not null;
-- Le responsable règle ces champs ; le propriétaire (user_id) et assigned_by ne changent jamais.
grant update (title, category, at_time, days, once_date, team, remind, repeat_every, end_time, until_done, paused, share_mode, note, target_user, archived) on public.tasks to authenticated;

-- Réglage du responsable : être notifié (refus, tâches non faites, changements de planning).
alter table public.settings add column if not exists manager_notify boolean not null default true;

-- Heure de relève : un réglage GLOBAL du responsable (18h00 ou 18h30), pour toute l'équipe.
insert into public.app_config (key, value) values ('handover_min', 1110) on conflict (key) do nothing;

-- Notifications du responsable : une notification peut ne dépendre d'aucune tâche (changement de planning).
alter table public.push_outbox alter column task_id drop not null;
alter table public.push_outbox drop constraint if exists push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in ('declined', 'transfer', 'transfer_declined', 'transfer_expired', 'planning'));

-- ------------------------------------------------------------------ planning ---
-- Planning par caissier : la semaine type vit dans settings.schedule (7 lettres lun → dim : J, S, R ou -) ;
-- une EXCEPTION pour un jour précis vit ici. « frozen » : jour passé figé quand la semaine type change (jamais notifié).
create table if not exists public.planning_days (
  user_id      uuid not null references auth.users (id) on delete cascade,
  service_date date not null,
  team         text not null check (team in ('J', 'S', 'R')),
  frozen       boolean not null default false,
  updated_by   uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (user_id, service_date)
);

-- Historique des changements de planning : qui, quand, avant / après. (date nulle = semaine type, dow = jour de la semaine.)
create table if not exists public.planning_log (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,   -- le planning modifié
  actor_id     uuid references auth.users (id) on delete set null,           -- qui l'a modifié
  service_date date,
  dow          smallint check (dow between 0 and 6),
  before_team  text,
  after_team   text,
  at           timestamptz not null default now()
);
create index if not exists planning_log_user_idx on public.planning_log (user_id, at desc);

alter table public.planning_days enable row level security;
alter table public.planning_log  enable row level security;
revoke all on public.planning_log from anon, authenticated;
grant select, insert, update, delete on public.planning_days to authenticated;

-- Journée de service en cours à Paris : de 02h00 à 02h00 (avant 02h00, on est encore la veille).
create or replace function public.current_service_date() returns date
language sql stable set search_path = '' as $$
  select ((now() at time zone 'Europe/Paris') - interval '2 hours')::date;
$$;

-- Équipe d'un caissier pour une journée : l'exception du jour, sinon la semaine type. J / S / R, ou null (pas rempli).
create or replace function public.plan_letter(p_user uuid, p_date date) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select d.team from public.planning_days d where d.user_id = p_user and d.service_date = p_date),
    (select nullif(substr(s.schedule, extract(isodow from p_date)::int, 1), '-') from public.settings s where s.user_id = p_user)
  );
$$;

-- A-t-il un jour « J » (ou « S ») quelque part dans son planning ? (sert à la règle d'accès aux tâches)
create or replace function public.plan_has(p_user uuid, p_letter text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.settings s where s.user_id = p_user and position(p_letter in coalesce(s.schedule, '')) > 0)
      or exists (select 1 from public.planning_days d where d.user_id = p_user and d.team = p_letter);
$$;

create or replace function public.is_manager_id(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_user and role = 'responsable');
$$;

-- Ce responsable veut-il les notifications de suivi ?
create or replace function public.manager_wants_notice(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_manager_id(p_user) and coalesce((select manager_notify from public.settings where user_id = p_user), true);
$$;

-- Planning : chacun lit et écrit le SIEN, jamais un jour passé ; le responsable lit tout et corrige.
drop policy if exists planning_days_select on public.planning_days;
create policy planning_days_select on public.planning_days for select to authenticated
  using (user_id = auth.uid() or public.is_manager());
drop policy if exists planning_days_insert on public.planning_days;
create policy planning_days_insert on public.planning_days for insert to authenticated
  with check (user_id = auth.uid() and service_date >= public.current_service_date() and not frozen);
drop policy if exists planning_days_update on public.planning_days;
create policy planning_days_update on public.planning_days for update to authenticated
  using (user_id = auth.uid() and service_date >= public.current_service_date())
  with check (user_id = auth.uid() and service_date >= public.current_service_date() and not frozen);
drop policy if exists planning_days_delete on public.planning_days;
create policy planning_days_delete on public.planning_days for delete to authenticated
  using (user_id = auth.uid() and service_date >= public.current_service_date());

-- ----------------------------- qui reçoit quelle tâche, quel jour (d'après le planning) ---
create or replace function public.task_applies_on(p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tasks t
     where t.id = p_task and not t.paused and not t.archived
       and ((t.once_date is not null and t.once_date = p_date)
         or (t.once_date is null and (extract(isodow from p_date)::int - 1)::smallint = any (t.days)))
  );
$$;

-- Un caissier reçoit la tâche CE JOUR-LÀ si : elle tombe ce jour, elle le vise (ou vise son équipe d'après SON planning
-- du jour), et ce n'est pas un repos. Planning non rempli = aucune tâche.
create or replace function public.receives_task(p_user uuid, p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_cashier(p_user) and public.task_applies_on(p_task, p_date)
     and exists (
       select 1 from public.tasks t
        where t.id = p_task and not t.is_test and (t.target_user is null or t.target_user = p_user)
          and case public.plan_letter(p_user, p_date)
                when 'J' then t.team in ('jour', 'both')
                when 'S' then t.team in ('soir', 'both')
                else false end
     );
$$;

-- Règle de LECTURE d'une tâche par un caissier : elle le vise, ou vise une équipe où il travaille (d'après son planning).
create or replace function public.sees_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_cashier(auth.uid()) and exists (
    select 1 from public.tasks t
     where t.id = p_task and not t.archived and not t.is_test
       and (t.target_user = auth.uid()
         or (t.target_user is null and case t.team
               when 'jour' then public.plan_has(auth.uid(), 'J')
               when 'soir' then public.plan_has(auth.uid(), 'S')
               else public.plan_has(auth.uid(), 'J') or public.plan_has(auth.uid(), 'S') end))
  );
$$;

-- Puis-je agir (cocher, reporter, refuser…) sur cette tâche pour cette journée ?
-- Le responsable : ses propres tâches. Le caissier : une tâche qu'il reçoit ce jour-là, ou transmise / partagée et acceptée.
create or replace function public.can_act_on_task_date(p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_task(p_task)
      or public.receives_task(auth.uid(), p_task, p_date)
      or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted')
      or exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid() and status = 'accepted');
$$;

-- -------------------------------------------------------------- droits sur les tâches ---
-- Seul le RESPONSABLE crée, modifie et supprime. Un caissier qui essaie (même directement par l'API) reçoit un refus.
drop policy if exists tasks_insert_own on public.tasks;
drop policy if exists tasks_insert_assigned on public.tasks;
drop policy if exists tasks_insert_manager on public.tasks;
create policy tasks_insert_manager on public.tasks for insert to authenticated
  with check (public.is_manager() and user_id = auth.uid() and assigned_by is null);
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_manager());

-- Lecture : le responsable voit tout (y compris les archivées). Un caissier voit les tâches qui le concernent (d'après son
-- planning), celles qu'on lui a transmises, et celles partagées (mode test). Une tâche de test n'est lisible que par son
-- propriétaire et le compte de test désigné.
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (
    public.is_manager()
    or (
      (public.sees_task(id) or public.is_shared_with_me(id) or public.is_transferred_to_me(id))
      and not archived
      and (not is_test or user_id = auth.uid() or public.is_test_viewer())
    )
  );

-- Tâches faites : les miennes, sur une tâche que je reçois ce jour-là (ou transmise / partagée acceptée).
drop policy if exists task_done_own on public.task_done;
create policy task_done_own on public.task_done for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_act_on_task_date(task_id, service_date));

-- Partager librement une tâche : fini pour les caissiers (réservé au responsable, qui s'en sert seulement pour le mode test).
create or replace function public.share_task(p_task uuid, p_recipients uuid[], p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() or not public.owns_task(p_task) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_mode not in ('each', 'one') then raise exception 'mode invalide' using errcode = '22023'; end if;
  p_recipients := coalesce(p_recipients, '{}');
  if cardinality(p_recipients) > 20 then raise exception 'trop de collègues' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_recipients) r where r = auth.uid() or not public.is_cashier(r)) then
    raise exception 'collègue invalide' using errcode = '22023';
  end if;
  if (select is_test from public.tasks where id = p_task)
     and exists (select 1 from unnest(p_recipients) r where r is distinct from public.test_user_id()) then
    raise exception 'tâche de test : seulement le compte de test' using errcode = '42501';
  end if;
  delete from public.task_shares where task_id = p_task and recipient_id <> all (p_recipients);
  insert into public.task_shares (task_id, recipient_id)
    select p_task, r from (select distinct unnest(p_recipients) as r) x on conflict do nothing;
  update public.tasks set share_mode = case when cardinality(p_recipients) = 0 then null else p_mode end where id = p_task;
end;
$$;

-- La liste des collègues n'est plus utile aux caissiers : seul le responsable la lit (prénoms).
create or replace function public.colleagues() returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom from public.profiles p
   where public.is_manager() and p.role = 'caissier' and p.id <> auth.uid()
   order by p.prenom;
$$;

-- Qui s'occupe de quoi (mode « un seul s'en occupe ») : un caissier ne voit QUE « Prénom s'en occupe » des tâches qu'il reçoit.
create or replace function public.claims_overview(p_dates date[])
returns table (task_id uuid, service_date date, user_id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select c.task_id, c.service_date, c.user_id, p.prenom
    from public.task_claims c join public.profiles p on p.id = c.user_id
   where c.service_date = any (p_dates) and (public.is_manager() or public.can_act_on_task_date(c.task_id, c.service_date));
$$;

-- Les statuts des participants : réservé au responsable (un caissier ne voit jamais les statuts des autres).
create or replace function public.share_overview(p_task uuid, p_date date)
returns table (user_id uuid, prenom text, is_owner boolean, share_status text, progress text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    with people as (
      select t.user_id as uid, true as owner, 'accepted'::text as st from public.tasks t where t.id = p_task
      union all
      select s.recipient_id, false, s.status from public.task_shares s where s.task_id = p_task
    )
    select pe.uid, pr.prenom, pe.owner, pe.st,
           case
             when exists (select 1 from public.task_done d where d.task_id = p_task and d.user_id = pe.uid and d.service_date = p_date) then 'done'
             when exists (select 1 from public.task_claims c where c.task_id = p_task and c.user_id = pe.uid and c.service_date = p_date) then 'taken'
             when exists (select 1 from public.task_progress g where g.task_id = p_task and g.user_id = pe.uid and g.service_date = p_date) then 'seen'
             else 'sent'
           end
      from people pe join public.profiles pr on pr.id = pe.uid
     order by pe.owner desc, pr.prenom;
end;
$$;

-- ----------------------------------------------------- statut d'une tâche, par caissier ---
-- À faire / vue / reportée / faite / refusée / transmise / abandonnée (« non faite » se déduit : fin d'équipe passée).
create or replace function public.occ_status(p_user uuid, p_task uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out record; v_post timestamptz; v_status text := 'todo'; v_to text; v_last timestamptz;
begin
  select status, reason into v_out from public.task_outcomes where task_id = p_task and user_id = p_user and service_date = p_date;
  select max(postponed_until) into v_post from public.task_occurrences where task_id = p_task and user_id = p_user and service_date = p_date and status = 'postponed';
  select max(created_at) into v_last from public.task_events where task_id = p_task and user_id = p_user and service_date = p_date;
  if exists (select 1 from public.task_done where task_id = p_task and user_id = p_user and service_date = p_date) then v_status := 'done';
  elsif v_out.status is not null then v_status := v_out.status;
  elsif v_post is not null then v_status := 'postponed';
  elsif exists (select 1 from public.task_progress where task_id = p_task and user_id = p_user and service_date = p_date)
     or exists (select 1 from public.task_occurrences where task_id = p_task and user_id = p_user and service_date = p_date and status = 'seen') then v_status := 'seen';
  end if;
  if v_status = 'handed' then
    select case when t.whole_team then 'toute la prochaine équipe' else p.prenom end into v_to
      from public.task_transfers t join public.profiles p on p.id = t.to_user
     where t.task_id = p_task and t.from_user = p_user and t.service_date = p_date and t.status in ('pending', 'accepted')
     order by (t.status = 'accepted') desc limit 1;
  end if;
  return jsonb_build_object('status', v_status, 'postponed_until', v_post, 'reason', v_out.reason, 'handed_to', v_to, 'last_at', v_last);
end;
$$;
revoke all on function public.occ_status(uuid, uuid, date) from public, anon, authenticated;

-- Mon statut (le mien seulement).
create or replace function public.my_status(p_task uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.can_act_on_task_date(p_task, p_date) or public.sees_task(p_task) or public.owns_task(p_task) or public.is_shared_with_me(p_task) or public.is_transferred_to_me(p_task)) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  return public.occ_status(auth.uid(), p_task, p_date) - 'last_at';
end;
$$;

-- Historique d'une tâche pour une journée : le responsable voit tout ; un caissier ne voit QUE ses propres changements.
create or replace function public.task_history(p_task uuid, p_date date) returns table (prenom text, action text, detail text, created_at timestamptz, concerned text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.is_manager() or public.can_act_on_task_date(p_task, p_date) or public.is_shared_with_me(p_task) or public.is_transferred_to_me(p_task)) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  return query
    select pa.prenom, e.action, e.detail, e.created_at, pu.prenom
      from public.task_events e
      left join public.profiles pa on pa.id = e.actor_id
      left join public.profiles pu on pu.id = e.user_id
     where e.task_id = p_task and e.service_date = p_date and (public.is_manager() or e.user_id = auth.uid())
     order by e.created_at, e.id;
end;
$$;

-- Suivi du service (responsable) : pour une journée, chaque tâche et le statut de chaque caissier concerné.
create or replace function public.service_overview(p_date date)
returns table (task_id uuid, title text, at_time text, team text, share_mode text, user_id uuid, prenom text, letter text, status text, reason text, handed_to text, postponed_until timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select t.id, t.title, t.at_time, t.team, t.share_mode, c.id, c.prenom, public.plan_letter(c.id, p_date),
           s.v ->> 'status', s.v ->> 'reason', s.v ->> 'handed_to', (s.v ->> 'postponed_until')::timestamptz, (s.v ->> 'last_at')::timestamptz
      from public.tasks t
      join public.profiles c on c.role = 'caissier'
      cross join lateral (select public.occ_status(c.id, t.id, p_date) as v) s
     where not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
     order by t.at_time, t.title, c.prenom;
end;
$$;

-- ---------------------------------------------------------------- réglages du responsable ---
create or replace function public.get_handover() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.app_config where key = 'handover_min'), 1110);
$$;
create or replace function public.set_handover(p_min integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_min not in (1080, 1110) then raise exception 'relève invalide' using errcode = '22023'; end if;
  insert into public.app_config (key, value) values ('handover_min', p_min) on conflict (key) do update set value = excluded.value;
end;
$$;

-- --------------------------------------------- planning : historique et notification du responsable ---
create or replace function public.team_label(p text) returns text
language sql immutable set search_path = '' as $$
  select case p when 'J' then 'Jour' when 'S' then 'Soir' when 'R' then 'Repos' else 'pas indiqué' end;
$$;

-- Prévient les responsables (qui l'ont demandé) qu'un CAISSIER a changé son planning pour aujourd'hui ou demain.
create or replace function public.notify_planning_change(p_user uuid, p_actor uuid, p_date date, p_before text, p_after text) returns void
language plpgsql security definer set search_path = '' as $$
declare m uuid; v_name text; v_today date := public.current_service_date();
begin
  if p_before is not distinct from p_after then return; end if;
  if p_date < v_today or p_date > v_today + 1 then return; end if;
  if p_actor is null or p_actor <> p_user or not public.is_cashier(p_actor) then return; end if;   -- seulement quand le caissier lui-même agit
  select prenom into v_name from public.profiles where id = p_user;
  for m in select p.id from public.profiles p where p.role = 'responsable' and public.manager_wants_notice(p.id) loop
    insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail)
      values (m, 'planning', null, p_date, v_name,
        (case when p_date = v_today then 'Aujourd''hui' else 'Demain' end) || ' (' || to_char(p_date, 'DD/MM') || ') : ' || public.team_label(p_before) || ' → ' || public.team_label(p_after));
  end loop;
end;
$$;

-- Exceptions (un jour précis) : journal + notification.
create or replace function public.log_planning_day() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_date date; v_before text; v_after text; v_week text;
begin
  if tg_op = 'INSERT' and new.frozen then return new; end if;          -- jour figé automatiquement : pas un changement
  v_user := coalesce(new.user_id, old.user_id);
  v_date := coalesce(new.service_date, old.service_date);
  v_week := (select nullif(substr(s.schedule, extract(isodow from v_date)::int, 1), '-') from public.settings s where s.user_id = v_user);
  v_before := case when tg_op = 'INSERT' then v_week else old.team end;
  v_after := case when tg_op = 'DELETE' then v_week else new.team end;
  if v_before is not distinct from v_after then return coalesce(new, old); end if;
  insert into public.planning_log (user_id, actor_id, service_date, before_team, after_team) values (v_user, auth.uid(), v_date, v_before, v_after);
  perform public.notify_planning_change(v_user, auth.uid(), v_date, v_before, v_after);
  return coalesce(new, old);
end;
$$;
drop trigger if exists planning_days_log on public.planning_days;
create trigger planning_days_log after insert or update or delete on public.planning_days for each row execute function public.log_planning_day();

-- Semaine type : on FIGE les 14 derniers jours (les jours passés ne changent jamais), puis journal + notification.
create or replace function public.log_planning_week() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_today date := public.current_service_date(); d date; dw integer; a text; b text; ex text;
begin
  if new.schedule is not distinct from old.schedule then return new; end if;
  for i in 1..14 loop
    d := v_today - i;
    a := nullif(substr(old.schedule, extract(isodow from d)::int, 1), '-');
    if a is not null then
      insert into public.planning_days (user_id, service_date, team, frozen, updated_by) values (new.user_id, d, a, true, null) on conflict do nothing;
    end if;
  end loop;
  for dw in 1..7 loop
    a := nullif(substr(coalesce(old.schedule, ''), dw, 1), '-');
    b := nullif(substr(coalesce(new.schedule, ''), dw, 1), '-');
    if a is distinct from b then
      insert into public.planning_log (user_id, actor_id, dow, before_team, after_team) values (new.user_id, auth.uid(), dw - 1, a, b);
    end if;
  end loop;
  -- notification pour aujourd'hui et demain, si une exception ne les couvre pas déjà
  for d in select v_today + k from generate_series(0, 1) k loop
    a := nullif(substr(coalesce(old.schedule, ''), extract(isodow from d)::int, 1), '-');
    b := nullif(substr(coalesce(new.schedule, ''), extract(isodow from d)::int, 1), '-');
    ex := (select pd.team from public.planning_days pd where pd.user_id = new.user_id and pd.service_date = d);
    if ex is null then perform public.notify_planning_change(new.user_id, auth.uid(), d, a, b); end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists settings_planning_log on public.settings;
create trigger settings_planning_log after update of schedule on public.settings for each row execute function public.log_planning_week();
revoke all on function public.log_planning_day(), public.log_planning_week(), public.notify_planning_change(uuid, uuid, date, text, text) from public, anon, authenticated;

-- Historique (qui, quand, avant / après) : le responsable lit tout ; un caissier lit le sien.
create or replace function public.planning_history(p_user uuid default null, p_limit integer default 60)
returns table (id bigint, prenom text, actor text, service_date date, dow smallint, before_team text, after_team text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  if not public.is_manager() then p_user := auth.uid(); end if;
  return query
    select l.id, pu.prenom, pa.prenom, l.service_date, l.dow, l.before_team, l.after_team, l.at
      from public.planning_log l
      join public.profiles pu on pu.id = l.user_id
      left join public.profiles pa on pa.id = l.actor_id
     where (p_user is null or l.user_id = p_user)
     order by l.at desc, l.id desc limit least(greatest(p_limit, 1), 200);
end;
$$;

-- Planning de toute l'équipe (responsable) : une ligne par caissier et par jour, de p_from sur p_days jours.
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
     where c.role = 'caissier'
     order by c.prenom, d;
end;
$$;

-- Le responsable corrige le planning d'un caissier (erreur de saisie) : un jour précis (null = retire l'exception) ou la semaine type.
create or replace function public.planning_set_day(p_user uuid, p_date date, p_team text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if not public.is_cashier(p_user) then raise exception 'caissier invalide' using errcode = '22023'; end if;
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
  if not public.is_cashier(p_user) then raise exception 'caissier invalide' using errcode = '22023'; end if;
  if p_schedule is not null and p_schedule !~ '^[JSR-]{7}$' then raise exception 'planning invalide' using errcode = '22023'; end if;
  update public.settings set schedule = nullif(p_schedule, '-------'), updated_at = now() where user_id = p_user;
end;
$$;

-- ------------------------------------------- actions des caissiers sur les tâches reçues ---
-- (même logique qu'avant ; l'accès se juge maintenant d'après le planning du jour, et le refus prévient le RESPONSABLE)
drop function if exists public.occ_act(uuid, date, text, integer, text);
create or replace function public.occ_act(p_task uuid, p_date date, p_action text, p_minutes integer default 10, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_mode text;
  v_owner uuid;
  v_assigner uuid;
  v_holder uuid;
  v_name text;
  v_notify uuid;
  v_tr record;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 140), '');
  n integer;
begin
  if me is null or not public.can_act_on_task_date(p_task, p_date) then raise exception 'non autorisé' using errcode = '42501'; end if;
  if p_action not in ('seen', 'taken', 'done', 'postpone', 'decline', 'abandon', 'reopen') then raise exception 'action invalide' using errcode = '22023'; end if;
  select share_mode, user_id, assigned_by into v_mode, v_owner, v_assigner from public.tasks where id = p_task;

  if p_action in ('taken', 'done') and v_mode = 'one' then
    insert into public.task_claims (task_id, service_date, user_id) values (p_task, p_date, me) on conflict do nothing;
    select user_id into v_holder from public.task_claims where task_id = p_task and service_date = p_date;
    if v_holder <> me then
      select prenom into v_name from public.profiles where id = v_holder;
      return jsonb_build_object('ok', false, 'taken_by', v_name);
    end if;
    update public.task_occurrences set status = 'dropped', reason = 'taken_by_other', updated_at = now()
     where task_id = p_task and service_date = p_date and user_id <> me and status in ('sent', 'seen', 'postponed');
  end if;

  if p_action = 'seen' then
    insert into public.task_progress (task_id, user_id, service_date, status) values (p_task, me, p_date, 'seen')
      on conflict (task_id, user_id, service_date) do nothing;
    update public.task_occurrences set status = 'seen', updated_at = now()
     where task_id = p_task and user_id = me and service_date = p_date and status = 'sent';
    if not exists (select 1 from public.task_events where task_id = p_task and user_id = me and service_date = p_date and action = 'seen') then
      perform public.log_event(p_task, me, p_date, 'seen', me);
    end if;

  elsif p_action = 'taken' then
    insert into public.task_progress (task_id, user_id, service_date, status) values (p_task, me, p_date, 'taken')
      on conflict (task_id, user_id, service_date) do update set status = 'taken', updated_at = now();
    update public.task_occurrences set status = 'taken', updated_at = now()
     where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'postponed');
    perform public.log_event(p_task, me, p_date, 'taken', me);

  elsif p_action = 'done' then
    insert into public.task_done (task_id, service_date, user_id) values (p_task, p_date, me) on conflict do nothing;
    update public.task_occurrences set status = 'done', updated_at = now()
     where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'taken', 'postponed');
    delete from public.task_outcomes where task_id = p_task and user_id = me and service_date = p_date;
    update public.task_transfers set status = 'closed', responded_at = now()
     where task_id = p_task and from_user = me and service_date = p_date and status = 'pending';

  elsif p_action = 'postpone' then
    p_minutes := greatest(1, least(coalesce(p_minutes, 10), 720));
    insert into public.task_progress (task_id, user_id, service_date, status) values (p_task, me, p_date, 'seen')
      on conflict (task_id, user_id, service_date) do nothing;
    update public.task_occurrences set status = 'postponed', postponed_until = now() + make_interval(mins => p_minutes), updated_at = now()
     where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'taken', 'postponed');
    get diagnostics n = row_count;
    if n = 0 then
      insert into public.task_occurrences (task_id, user_id, slot_at, service_date, status, postponed_until)
        values (p_task, me, date_trunc('minute', now()), p_date, 'postponed', now() + make_interval(mins => p_minutes))
        on conflict (task_id, user_id, slot_at) do update set status = 'postponed', postponed_until = excluded.postponed_until, updated_at = now();
    end if;
    perform public.log_event(p_task, me, p_date, 'postponed', me, p_minutes || ' min');

  elsif p_action = 'decline' then
    insert into public.task_outcomes (task_id, user_id, service_date, status, reason) values (p_task, me, p_date, 'declined', v_reason)
      on conflict (task_id, user_id, service_date) do update set status = 'declined', reason = excluded.reason, updated_at = now();
    update public.task_occurrences set status = 'dropped', reason = 'declined', updated_at = now()
     where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'taken', 'postponed');
    delete from public.task_claims where task_id = p_task and service_date = p_date and user_id = me;
    perform public.log_event(p_task, me, p_date, 'declined', me, v_reason);
    select * into v_tr from public.task_transfers where task_id = p_task and to_user = me and target_date = p_date and status = 'accepted' limit 1;
    if found then
      update public.task_transfers set status = 'declined', responded_at = now() where id = v_tr.id;
      perform public.transfer_finalize(v_tr.group_id, 'declined');
    else
      -- le RESPONSABLE qui a créé la tâche est prévenu (s'il a gardé les notifications de suivi)
      if v_owner <> me and public.manager_wants_notice(v_owner) then v_notify := v_owner;
      elsif v_owner <> me and not public.is_manager_id(v_owner) then v_notify := v_owner;
      elsif v_assigner is not null and v_assigner <> me and public.manager_wants_notice(v_assigner) then v_notify := v_assigner;
      end if;
      if v_notify is not null then
        insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail)
          values (v_notify, 'declined', p_task, p_date, (select prenom from public.profiles where id = me), v_reason);
      end if;
    end if;

  elsif p_action = 'abandon' then
    insert into public.task_outcomes (task_id, user_id, service_date, status, reason) values (p_task, me, p_date, 'abandoned', v_reason)
      on conflict (task_id, user_id, service_date) do update set status = 'abandoned', reason = excluded.reason, updated_at = now();
    update public.task_occurrences set status = 'dropped', reason = 'abandoned', updated_at = now()
     where task_id = p_task and user_id = me and service_date = p_date and status in ('sent', 'seen', 'taken', 'postponed');
    perform public.log_event(p_task, me, p_date, 'abandoned', me, v_reason);

  else
    delete from public.task_outcomes where task_id = p_task and user_id = me and service_date = p_date and status in ('declined', 'abandoned');
    perform public.log_event(p_task, me, p_date, 'reopened', me);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Transmettre : l'accès se juge aussi d'après le planning du jour.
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
    if cardinality(v_ids) > 20 or exists (select 1 from unnest(v_ids) x where x = me or not public.is_cashier(x)) then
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

-- ------------------------------------------- planificateur (protégé par un secret) ---
-- Les tâches vont aux CAISSIERS seulement, d'après leur planning (calculé côté serveur de rappels avec plan_days).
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
        join public.profiles pr on pr.id = u.uid and pr.role = 'caissier'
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

-- Notifications de partage / « s'en occupe » / boîte d'envoi (refus, transmissions, planning) : tests et planificateur.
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
      from upd u join public.profiles p on p.role = 'caissier' and p.id <> u.user_id and public.receives_task(p.id, u.task_id, u.service_date)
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

-- Heure d'une tâche en « minutes étendues » (après minuit = + 24 h), pour les plages d'équipe.
create or replace function public.time_key(p_time text) returns integer
language sql immutable set search_path = '' as $$
  select case when split_part(p_time, ':', 1)::int * 60 + split_part(p_time, ':', 2)::int < 120
              then split_part(p_time, ':', 1)::int * 60 + split_part(p_time, ':', 2)::int + 1440
              else split_part(p_time, ':', 1)::int * 60 + split_part(p_time, ':', 2)::int end;
$$;

-- Tâches NON FAITES d'une équipe pour une journée (responsable) : { total, lines:[{prenom, count}] }.
create or replace function public.missed_summary(p_date date, p_team text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_handover integer := public.get_handover(); v_from integer; v_to integer; v_letter text := case p_team when 'jour' then 'J' else 'S' end; r record; v_lines jsonb := '[]'::jsonb; v_total integer := 0;
begin
  v_from := case p_team when 'jour' then 630 else v_handover end;
  v_to := case p_team when 'jour' then v_handover else 1559 end;
  for r in
    select c.prenom, count(*)::int as n
      from public.tasks t
      join public.profiles c on c.role = 'caissier' and public.plan_letter(c.id, p_date) = v_letter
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
revoke all on function public.missed_summary(date, text) from public, anon, authenticated;

-- Résumé de fin d'équipe pour le responsable : une seule fois par journée et équipe (verrou), jamais s'il ne reste rien.
create or replace function public.push_manager_summary(p_secret text, p_date date, p_team text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sum jsonb; v_mgrs jsonb;
begin
  perform public.push_assert(p_secret);
  v_sum := public.missed_summary(p_date, p_team);
  if (v_sum ->> 'total')::int = 0 then return jsonb_build_object('total', 0, 'lines', '[]'::jsonb, 'managers', '[]'::jsonb); end if;
  with ins as (
    insert into public.service_reports (user_id, service_date, team, remaining)
      select p.id, p_date, p_team, least((v_sum ->> 'total')::int, 32000) from public.profiles p
       where p.role = 'responsable' and public.manager_wants_notice(p.id)
    on conflict (user_id, service_date, team) do nothing returning user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', i.user_id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = i.user_id))), '[]'::jsonb)
    into v_mgrs from ins i;
  return v_sum || jsonb_build_object('managers', v_mgrs);
end;
$$;

-- ------------------------------------------------------------ données existantes ---
-- 1) Les tâches créées par un CAISSIER sont ARCHIVÉES (rien n'est supprimé) : invisibles, jamais rappelées.
update public.tasks set archived = true
 where not archived and not is_test and assigned_by is null
   and user_id in (select id from public.profiles where role = 'caissier');
-- 2) Les tâches que le responsable avait ASSIGNÉES à un caissier précis deviennent des tâches du responsable, ciblées sur ce caissier.
update public.tasks set target_user = user_id, user_id = assigned_by, assigned_by = null
 where assigned_by is not null and not archived and public.is_manager_id(assigned_by);

-- ------------------------------------------------------------------- droits ---
revoke all on function public.current_service_date(), public.plan_letter(uuid, date), public.plan_has(uuid, text), public.is_manager_id(uuid),
  public.manager_wants_notice(uuid), public.task_applies_on(uuid, date), public.receives_task(uuid, uuid, date), public.sees_task(uuid),
  public.can_act_on_task_date(uuid, date), public.team_label(text), public.time_key(text) from public, anon;
grant execute on function public.current_service_date(), public.plan_letter(uuid, date), public.plan_has(uuid, text), public.is_manager_id(uuid),
  public.manager_wants_notice(uuid), public.task_applies_on(uuid, date), public.receives_task(uuid, uuid, date), public.sees_task(uuid),
  public.can_act_on_task_date(uuid, date), public.team_label(text), public.time_key(text) to authenticated;

revoke all on function public.share_task(uuid, uuid[], text), public.colleagues(), public.claims_overview(date[]), public.share_overview(uuid, date),
  public.my_status(uuid, date), public.task_history(uuid, date), public.service_overview(date), public.get_handover(), public.set_handover(integer),
  public.planning_history(uuid, integer), public.team_planning(date, integer), public.planning_set_day(uuid, date, text), public.planning_set_week(uuid, text),
  public.occ_act(uuid, date, text, integer, text), public.transfer_send(uuid, date, uuid[], date, text, text) from public, anon;
grant execute on function public.share_task(uuid, uuid[], text), public.colleagues(), public.claims_overview(date[]), public.share_overview(uuid, date),
  public.my_status(uuid, date), public.task_history(uuid, date), public.service_overview(date), public.get_handover(), public.set_handover(integer),
  public.planning_history(uuid, integer), public.team_planning(date, integer), public.planning_set_day(uuid, date, text), public.planning_set_week(uuid, text),
  public.occ_act(uuid, date, text, integer, text), public.transfer_send(uuid, date, uuid[], date, text, text) to authenticated;

revoke all on function public.push_tick_data(text, date[]) from public;
revoke all on function public.push_manager_summary(text, date, text) from public;
grant execute on function public.push_tick_data(text, date[]) to anon, authenticated;
grant execute on function public.push_manager_summary(text, date, text) to anon, authenticated;
