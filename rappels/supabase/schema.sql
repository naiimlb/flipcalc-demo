-- =============================================================================
--  HB Rappels : schéma Supabase (tables + sécurité RLS)
--  À coller en entier dans Supabase → SQL Editor → New query → Run.
--  Peut être relancé sans risque (idempotent). Testé : npm test (tests/rls.test.ts).
--
--  Données stockées : prénom, email, tâches. Rien d'autre.
--  Règle d'or : chaque ligne appartient à un utilisateur (user_id) et la base
--  refuse (RLS) tout accès aux lignes des autres.
-- =============================================================================

-- ----------------------------------------------------------------- profils ---
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  prenom     text not null check (char_length(prenom) between 1 and 30),
  role       text not null default 'caissier' check (role in ('caissier', 'responsable')),
  created_at timestamptz not null default now()
);

-- Fonctions d'aide pour les policies (security definer : elles lisent profiles
-- sans repasser par les policies, ce qui évite les boucles infinies).
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'responsable');
$$;

create or replace function public.is_cashier(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = uid and role = 'caissier');
$$;

revoke all on function public.is_manager() from public, anon;
revoke all on function public.is_cashier(uuid) from public, anon;
grant execute on function public.is_manager() to authenticated;
grant execute on function public.is_cashier(uuid) to authenticated;

-- À chaque nouveau compte : profil (rôle TOUJOURS « caissier ») + réglages.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, prenom)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'prenom'), ''), 'Caissier'), 30)
  );
  insert into public.settings (user_id) values (new.id);
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------- réglages ---
create table if not exists public.settings (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  tva            numeric(4, 1) not null default 10 check (tva between 0 and 30),
  default_remind smallint not null default 5 check (default_remind in (0, 5, 15)),
  notify         boolean not null default true,
  handover_min   smallint not null default 1110 check (handover_min in (1080, 1110)),  -- relève : 18h00 ou 18h30
  schedule       text check (schedule ~ '^[JSR-]{7}$'),                                -- mon planning lun → dim : J, S, R ou -
  updated_at     timestamptz not null default now()
);
-- Mise à jour d'une base existante (sans effet sur une base neuve).
alter table public.settings add column if not exists handover_min smallint not null default 1110 check (handover_min in (1080, 1110));
alter table public.settings add column if not exists schedule text check (schedule ~ '^[JSR-]{7}$');

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------------ tâches ---
create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,   -- le caissier concerné
  assigned_by uuid references auth.users (id) on delete set null,          -- le responsable, si assignée
  title       text not null check (char_length(title) between 1 and 60),
  category    text not null check (category in ('Caisse', 'Salle', 'Stock', 'Hygiène', 'Autre')),
  at_time     text not null check (at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days        smallint[] not null default '{}' check (days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  once_date   date,                                                         -- tâche ponctuelle (service de ce jour)
  team        text not null default 'both' check (team in ('jour', 'soir', 'both')), -- pour quelle équipe
  remind      smallint not null default 5 check (remind between 0 and 240),        -- rappel X minutes avant
  repeat_every smallint check (repeat_every between 5 and 720),                       -- répéter toutes les X min (null = une seule fois)
  end_time    text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),               -- fin de la fenêtre de répétition
  until_done  boolean not null default true,                                           -- arrêter les rappels dès que la tâche est cochée
  paused      boolean not null default false,                                          -- tâche en pause : ni affichée ni rappelée
  share_mode  text check (share_mode in ('each', 'one')),                              -- partagée : chacun la fait / un seul s'en occupe
  note        text check (char_length(note) <= 200),
  created_at  timestamptz not null default now(),
  constraint tasks_repeat_needs_end check (repeat_every is null or end_time is not null)
);
-- Mise à jour d'une base existante (sans effet sur une base neuve) : les tâches déjà créées gardent leur comportement.
alter table public.tasks add column if not exists team text not null default 'both' check (team in ('jour', 'soir', 'both'));
alter table public.tasks add column if not exists repeat_every smallint check (repeat_every between 5 and 720);
alter table public.tasks add column if not exists end_time text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
alter table public.tasks add column if not exists until_done boolean not null default true;
alter table public.tasks add column if not exists paused boolean not null default false;
alter table public.tasks drop constraint if exists tasks_remind_check;
alter table public.tasks add constraint tasks_remind_check check (remind between 0 and 240);
alter table public.tasks drop constraint if exists tasks_repeat_needs_end;
alter table public.tasks add constraint tasks_repeat_needs_end check (repeat_every is null or end_time is not null);
create index if not exists tasks_user_idx on public.tasks (user_id);

-- Tâches faites : une ligne par tâche et par service.
create table if not exists public.task_done (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  service_date date not null,
  user_id      uuid not null references auth.users (id) on delete cascade,
  done_at      timestamptz not null default now(),
  primary key (task_id, service_date, user_id)
);
create index if not exists task_done_user_idx on public.task_done (user_id, service_date);

-- ------------------------------------------------------------ notifications push ---
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth_key   text not null,
  created_at timestamptz not null default now()
);

-- Rappels déjà envoyés : une ligne par tâche, par journée de service et par créneau. La clé primaire empêche tout
-- doublon : le serveur « réserve » le créneau en insérant la ligne AVANT d'envoyer. Aucun accès pour les utilisateurs.
create table if not exists public.push_sent (
  user_id      uuid not null references auth.users (id) on delete cascade,
  task_id      uuid not null references public.tasks (id) on delete cascade,
  service_date date not null,
  slot_at      timestamptz not null,
  sent_at      timestamptz not null default now(),
  primary key (task_id, service_date, slot_at)
);
create index if not exists push_sent_sent_at_idx on public.push_sent (sent_at);

-- =============================================================================
--  SÉCURITÉ : RLS partout + droits minimum
-- =============================================================================
alter table public.profiles           enable row level security;
alter table public.settings           enable row level security;
alter table public.tasks              enable row level security;
alter table public.task_done          enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_sent          enable row level security;

-- On retire tout, puis on redonne seulement ce qui est nécessaire (anon = personne).
revoke all on public.profiles, public.settings, public.tasks, public.task_done,
              public.push_subscriptions, public.push_sent
  from anon, authenticated;
-- push_sent : aucune policy et aucun droit → seules les fonctions push_* ci-dessous (protégées par un secret) y touchent.

-- profiles : je me vois ; le responsable voit les caissiers. Je ne peux changer que mon prénom.
grant select on public.profiles to authenticated;
grant update (prenom) on public.profiles to authenticated;
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (public.is_manager() and role = 'caissier'));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- settings : les miens uniquement.
grant select, insert, update on public.settings to authenticated;
drop policy if exists settings_own on public.settings;
create policy settings_own on public.settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- tasks : je lis/modifie/supprime les miennes. Je ne peux pas changer user_id ni assigned_by.
grant select, insert, delete on public.tasks to authenticated;
grant update (title, category, at_time, days, once_date, team, remind, repeat_every, end_time, until_done, paused, note) on public.tasks to authenticated;
drop policy if exists tasks_insert_own on public.tasks;
create policy tasks_insert_own on public.tasks for insert to authenticated
  with check (user_id = auth.uid() and assigned_by is null);
-- Le responsable peut CRÉER une tâche pour un caissier (pas la lire, pas la modifier).
drop policy if exists tasks_insert_assigned on public.tasks;
create policy tasks_insert_assigned on public.tasks for insert to authenticated
  with check (
    public.is_manager() and assigned_by = auth.uid()
    and user_id <> auth.uid() and public.is_cashier(user_id)
  );
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated
  using (user_id = auth.uid());

-- task_done : voir la section « partage » plus bas (une ligne par personne).
grant select, insert, delete on public.task_done to authenticated;

-- push_subscriptions : les miennes uniquement.
grant select, insert, delete on public.push_subscriptions to authenticated;
grant update (p256dh, auth_key) on public.push_subscriptions to authenticated;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ------------------------------------------------------------ planificateur de rappels ---
-- Fonctions appelées UNIQUEMENT par la route /api/push/tick, avec un secret partagé (CRON_SECRET) stocké dans le
-- coffre-fort de Supabase (Vault, nom « hb_cron_secret »). Sans le bon secret, elles refusent tout. Cela évite de
-- confier la clé service_role à l'application.
create or replace function public.push_assert(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or p_secret = '' or not exists (
    select 1 from vault.decrypted_secrets where name = 'hb_cron_secret' and decrypted_secret = p_secret
  ) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.push_remove_sub(p_secret text, p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;

revoke all on function public.push_assert(text) from public, anon, authenticated;
revoke all on function public.push_remove_sub(text, text) from public;
grant execute on function public.push_remove_sub(text, text) to anon, authenticated;

-- =============================================================================
--  PARTAGE ENTRE COLLÈGUES, LIEN PROFOND ET RELANCES (voir docs/PARTAGE.md)
-- =============================================================================
-- ------------------------------------------------------------------ réglages ---
-- Réglages des relances, modifiables sans toucher au code (voir docs/PARTAGE.md) :
--   update public.app_config set value = 10 where key = 'relance_delay_min';   -- délai avant relance (minutes)
--   update public.app_config set value = 3  where key = 'relance_max';         -- nombre maximum de relances
create table if not exists public.app_config (key text primary key, value integer not null check (value >= 0));
insert into public.app_config (key, value) values ('relance_delay_min', 5), ('relance_max', 6) on conflict (key) do nothing;
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

-- ----------------------------------------------------------------- partage ---
alter table public.tasks add column if not exists share_mode text check (share_mode in ('each', 'one'));
grant update (title, category, at_time, days, once_date, team, remind, repeat_every, end_time, until_done, paused, share_mode, note) on public.tasks to authenticated;

create table if not exists public.task_shares (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at   timestamptz not null default now(),
  notified_at  timestamptz,                       -- notification « t'a partagé une tâche » envoyée
  primary key (task_id, recipient_id)
);
create index if not exists task_shares_recipient_idx on public.task_shares (recipient_id);

-- Mode « un seul s'en occupe » : le premier qui prend la tâche (pour une journée de service) l'a.
create table if not exists public.task_claims (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  service_date date not null,
  user_id      uuid not null references auth.users (id) on delete cascade,
  claimed_at   timestamptz not null default now(),
  notified_at  timestamptz,                       -- notification « Prénom s'en occupe » envoyée
  primary key (task_id, service_date)
);

-- Avancement d'une personne sur une tâche pour une journée : vue / en cours.
create table if not exists public.task_progress (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  service_date date not null,
  status       text not null check (status in ('seen', 'taken')),
  updated_at   timestamptz not null default now(),
  primary key (task_id, user_id, service_date)
);

-- Suivi de chaque occurrence (un rappel envoyé à une personne) : sert aux relances et à l'anti-doublon.
create table if not exists public.task_occurrences (
  task_id         uuid not null references public.tasks (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  slot_at         timestamptz not null,           -- instant prévu du rappel (identifie l'occurrence)
  service_date    date not null,
  status          text not null default 'sent' check (status in ('sent', 'seen', 'taken', 'done', 'postponed', 'dropped')),
  first_sent_at   timestamptz not null default now(),   -- envoyée à
  last_sent_at    timestamptz not null default now(),
  reminders       smallint not null default 0,          -- nombre de relances déjà envoyées
  postponed_until timestamptz,
  reason          text,                                  -- pourquoi « abandonnée » : max / taken_by_other / expired
  updated_at      timestamptz not null default now(),
  primary key (task_id, user_id, slot_at)
);
create index if not exists task_occurrences_open_idx on public.task_occurrences (status, last_sent_at);
create index if not exists task_occurrences_day_idx on public.task_occurrences (task_id, user_id, service_date);

-- « Tâche faite » : une ligne par PERSONNE (chacun coche de son côté).
alter table public.task_done drop constraint if exists task_done_pkey;
alter table public.task_done add primary key (task_id, service_date, user_id);

-- ------------------------------------------------------------ fonctions d'aide ---
create or replace function public.owns_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks where id = p_task and user_id = auth.uid());
$$;

create or replace function public.is_shared_with_me(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid());
$$;

-- Propriétaire, ou collègue qui a ACCEPTÉ le partage.
create or replace function public.can_act_on_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_task(p_task)
    or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted');
$$;

-- ------------------------------------------------------------------ sécurité ---
alter table public.task_shares      enable row level security;
alter table public.task_claims      enable row level security;
alter table public.task_progress    enable row level security;
alter table public.task_occurrences enable row level security;
revoke all on public.task_claims, public.task_progress, public.task_occurrences from anon, authenticated;
revoke all on public.task_shares from anon, authenticated;

-- Je lis une tâche si c'est la mienne OU si elle m'a été partagée. Jamais les autres.
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (user_id = auth.uid() or public.is_shared_with_me(id));

-- Partages : je vois ceux que j'ai créés et ceux qu'on m'a envoyés. Seul le destinataire répond (statut), rien d'autre.
grant select on public.task_shares to authenticated;
grant update (status) on public.task_shares to authenticated;
drop policy if exists task_shares_select on public.task_shares;
create policy task_shares_select on public.task_shares for select to authenticated
  using (recipient_id = auth.uid() or public.owns_task(task_id));
drop policy if exists task_shares_respond on public.task_shares;
create policy task_shares_respond on public.task_shares for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

-- Tâches faites : les miennes, pour une tâche sur laquelle j'ai le droit d'agir (la mienne, ou partagée et acceptée).
drop policy if exists task_done_own on public.task_done;
create policy task_done_own on public.task_done for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_act_on_task(task_id));

-- Les tâches qu'on m'a partagées (avec le prénom de leur créateur).
create or replace function public.shared_with_me() returns table (task_id uuid, owner_prenom text, status text, mode text)
language sql stable security definer set search_path = '' as $$
  select s.task_id, p.prenom, s.status, t.share_mode
    from public.task_shares s
    join public.tasks t on t.id = s.task_id
    join public.profiles p on p.id = t.user_id
   where s.recipient_id = auth.uid();
$$;

-- Accepter ou refuser (masquer) une tâche partagée avec moi.
create or replace function public.respond_share(p_task uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.task_shares set status = case when p_accept then 'accepted' else 'declined' end
   where task_id = p_task and recipient_id = auth.uid();
  if not found then raise exception 'non autorisé' using errcode = '42501'; end if;
end;
$$;

-- ------------------------------------------------------------------- droits ---
revoke all on function public.owns_task(uuid), public.is_shared_with_me(uuid), public.can_act_on_task(uuid) from public, anon;
grant execute on function public.owns_task(uuid), public.is_shared_with_me(uuid), public.can_act_on_task(uuid) to authenticated;

revoke all on function public.shared_with_me() from public, anon;
revoke all on function public.respond_share(uuid, boolean) from public, anon;
grant execute on function public.shared_with_me() to authenticated;
grant execute on function public.respond_share(uuid, boolean) to authenticated;


-- =============================================================================
--  PAGE DÉTAIL, BILAN DE FIN DE SERVICE, TRANSMISSION, STATUTS ET HISTORIQUE
--  (remplace can_act_on_task, la règle tasks_select, occ_act et les fonctions push_* ci-dessus)
-- =============================================================================
-- ------------------------------------------------------------------ réglages ---
-- Réglables sans toucher au code (voir docs/BILAN.md) :
--   update public.app_config set value = 90 where key = 'transfer_timeout_min';  -- délai de réponse à une transmission (minutes)
--   update public.app_config set value = 15 where key = 'bilan_reminder_min';    -- 2e rappel du bilan s'il n'a pas été ouvert (minutes)
insert into public.app_config (key, value) values ('transfer_timeout_min', 60), ('bilan_reminder_min', 10) on conflict (key) do nothing;

-- Réglage personnel : envoyer le bilan X minutes avant la fin de mon équipe.
alter table public.settings add column if not exists bilan_lead_min smallint not null default 15 check (bilan_lead_min between 0 and 120);

-- ------------------------------------------------------------------- tables ---
-- Issue d'une tâche pour UNE personne et UNE journée de service, quand elle n'est pas faite :
-- refusée, transmise à la prochaine équipe, abandonnée. (« Non faite » se déduit : fin d'équipe passée sans rien.)
create table if not exists public.task_outcomes (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  service_date date not null,
  status       text not null check (status in ('declined', 'handed', 'abandoned')),
  reason       text check (char_length(reason) <= 200),
  updated_at   timestamptz not null default now(),
  primary key (task_id, user_id, service_date)
);

-- Historique de chaque changement : qui (actor_id), quand (created_at), quoi (action).
create table if not exists public.task_events (
  id           bigint generated always as identity primary key,
  task_id      uuid not null references public.tasks (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,   -- la personne concernée
  service_date date not null,
  action       text not null check (action in ('seen', 'taken', 'postponed', 'done', 'declined', 'handed', 'transfer_accepted', 'transfer_declined', 'transfer_expired', 'abandoned', 'reopened')),
  actor_id     uuid references auth.users (id) on delete set null,
  detail       text,
  created_at   timestamptz not null default now()
);
create index if not exists task_events_task_idx on public.task_events (task_id, service_date, created_at);

-- Transmission d'une tâche à la prochaine équipe. « Toute la prochaine équipe » = une ligne par membre, même group_id :
-- le premier qui accepte la prend, les autres sont fermés.
create table if not exists public.task_transfers (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null,
  task_id      uuid not null references public.tasks (id) on delete cascade,
  service_date date not null,                      -- journée de service d'où part la tâche
  target_date  date not null,                      -- journée de service de la prochaine équipe
  target_team  text not null check (target_team in ('jour', 'soir')),
  from_user    uuid not null references auth.users (id) on delete cascade,
  to_user      uuid not null references auth.users (id) on delete cascade,
  whole_team   boolean not null default false,
  message      text check (char_length(message) <= 140),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'closed')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  responded_at timestamptz
);
create index if not exists task_transfers_to_idx on public.task_transfers (to_user, status);
create index if not exists task_transfers_group_idx on public.task_transfers (group_id);
create index if not exists task_transfers_task_idx on public.task_transfers (task_id);

-- Boîte d'envoi des notifications « événementielles » (refus, transmission…) : le planificateur les vide une fois.
create table if not exists public.push_outbox (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,   -- destinataire
  kind         text not null check (kind in ('declined', 'transfer', 'transfer_declined', 'transfer_expired')),
  task_id      uuid not null references public.tasks (id) on delete cascade,
  service_date date not null,
  who          text,                                -- prénom de l'autre personne
  detail       text,                                -- motif ou message
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
create index if not exists push_outbox_pending_idx on public.push_outbox (id) where sent_at is null;

-- Bilan de fin de service : une ligne par personne, journée et équipe (verrou anti-doublon + « ouvert »).
create table if not exists public.service_reports (
  user_id      uuid not null references auth.users (id) on delete cascade,
  service_date date not null,
  team         text not null check (team in ('jour', 'soir')),
  remaining    smallint not null default 0,
  sent_at      timestamptz not null default now(),
  reminded_at  timestamptz,
  opened_at    timestamptz,
  primary key (user_id, service_date, team)
);

alter table public.task_outcomes   enable row level security;
alter table public.task_events     enable row level security;
alter table public.task_transfers  enable row level security;
alter table public.push_outbox     enable row level security;
alter table public.service_reports enable row level security;
revoke all on public.task_outcomes, public.task_events, public.task_transfers, public.push_outbox, public.service_reports from anon, authenticated;

-- Quand une tâche est cochée, on l'écrit dans l'historique.
create or replace function public.log_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.task_events (task_id, user_id, service_date, action, actor_id) values (new.task_id, new.user_id, new.service_date, 'done', new.user_id);
  return new;
end;
$$;
drop trigger if exists task_done_log on public.task_done;
create trigger task_done_log after insert on public.task_done for each row execute function public.log_done();

create or replace function public.log_event(p_task uuid, p_user uuid, p_date date, p_action text, p_actor uuid, p_detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.task_events (task_id, user_id, service_date, action, actor_id, detail) values (p_task, p_user, p_date, p_action, p_actor, p_detail);
$$;
revoke all on function public.log_event(uuid, uuid, date, text, uuid, text) from public, anon, authenticated;
revoke all on function public.log_done() from public, anon, authenticated;

-- ------------------------------------------------------------ visibilité ---
-- Une tâche qu'on m'a transmise (quel que soit l'état de la transmission) m'est visible.
create or replace function public.is_transferred_to_me(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid());
$$;

-- Je peux agir (cocher…) : propriétaire, partage accepté, ou transmission acceptée.
create or replace function public.can_act_on_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_task(p_task)
    or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted')
    or exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid() and status = 'accepted');
$$;

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (user_id = auth.uid() or public.is_shared_with_me(id) or public.is_transferred_to_me(id));

-- ---------------------------------------------- actions sur une tâche (page détail) ---
-- Une réaction sur une tâche pour une journée de service :
--   seen (vu) · taken (je m'en occupe) · done (fait) · postpone (plus tard, p_minutes) ·
--   decline (je ne la ferai pas, motif facultatif) · abandon (laisser tomber) · reopen (reprendre)
-- Toutes sont un « signe de vie » : les relances s'arrêtent. Renvoie {ok:true} ou {ok:false, taken_by:'Prénom'}.
-- Mes issues (refusée / transmise / abandonnée) depuis une date.
create or replace function public.my_outcomes(p_since date) returns table (task_id uuid, service_date date, status text, reason text)
language sql stable security definer set search_path = '' as $$
  select o.task_id, o.service_date, o.status, o.reason from public.task_outcomes o
   where o.user_id = auth.uid() and o.service_date >= p_since;
$$;

-- ----------------------------------------------------------- transmission ---
-- Collègues de la prochaine équipe : ceux dont le planning indique cette équipe ce jour-là (prénom seulement).
create or replace function public.next_team_members(p_date date, p_team text) returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom
    from public.profiles p join public.settings s on s.user_id = p.id
   where auth.uid() is not null and p.role = 'caissier' and p.id <> auth.uid()
     and s.schedule is not null
     and substr(s.schedule, extract(isodow from p_date)::int, 1) = case p_team when 'jour' then 'J' when 'soir' then 'S' else '?' end
   order by p.prenom;
$$;

-- Si plus personne ne peut prendre la tâche (tous ont refusé / pas de réponse), elle revient à l'expéditeur, qui est prévenu.
create or replace function public.transfer_finalize(p_group uuid, p_why text) returns void
language plpgsql security definer set search_path = '' as $$
declare g record; n integer; v_who text; v_kind text;
begin
  if exists (select 1 from public.task_transfers where group_id = p_group and status in ('pending', 'accepted')) then return; end if;
  select * into g from public.task_transfers where group_id = p_group limit 1;
  if not found then return; end if;
  delete from public.task_outcomes where task_id = g.task_id and user_id = g.from_user and service_date = g.service_date and status = 'handed';
  get diagnostics n = row_count;
  if n = 0 then return; end if;
  v_kind := case when p_why = 'expired' then 'transfer_expired' else 'transfer_declined' end;
  if not g.whole_team then select prenom into v_who from public.profiles where id = g.to_user; end if;
  insert into public.push_outbox (user_id, kind, task_id, service_date, who) values (g.from_user, v_kind, g.task_id, g.service_date, v_who);
  perform public.log_event(g.task_id, g.from_user, g.service_date, v_kind, null, v_who);
end;
$$;

create or replace function public.transfer_sweep() returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  for g in
    with ex as (
      update public.task_transfers set status = 'expired', responded_at = now() where status = 'pending' and expires_at <= now() returning group_id
    ) select distinct group_id from ex
  loop
    perform public.transfer_finalize(g, 'expired');
  end loop;
end;
$$;
revoke all on function public.transfer_finalize(uuid, text), public.transfer_sweep() from public, anon, authenticated;

-- Accepter ou refuser une tâche transmise. Pour « toute l'équipe » : le premier qui accepte la prend.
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
    select coalesce(handover_min, 1110) into v_handover from public.settings where user_id = me;
    v_start := ((t.target_date::timestamp + make_interval(mins => case when t.target_team = 'jour' then 660 else coalesce(v_handover, 1110) end)) at time zone 'Europe/Paris');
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

-- Mes transmissions (envoyées et reçues) depuis une date. Rien d'autre que des prénoms.
create or replace function public.transfers_overview(p_since date)
returns table (id uuid, group_id uuid, task_id uuid, service_date date, target_date date, target_team text, from_user uuid, from_prenom text, to_user uuid, to_prenom text, whole_team boolean, message text, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.group_id, t.task_id, t.service_date, t.target_date, t.target_team, t.from_user, pf.prenom, t.to_user, pt.prenom, t.whole_team, t.message, t.status, t.created_at
    from public.task_transfers t
    join public.profiles pf on pf.id = t.from_user
    join public.profiles pt on pt.id = t.to_user
   where (t.from_user = auth.uid() or t.to_user = auth.uid()) and t.target_date >= p_since
   order by t.created_at;
$$;

-- Le bilan a été ouvert : pas de second rappel.
create or replace function public.bilan_open(p_date date) returns void
language sql security definer set search_path = '' as $$
  update public.service_reports set opened_at = now() where user_id = auth.uid() and service_date = p_date and opened_at is null;
$$;

-- ------------------------------------------- planificateur (protégé par un secret) ---
-- Réserve le bilan d'une personne pour une journée et une équipe : vrai la première fois (la seule qui enverra).
create or replace function public.push_bilan_claim(p_secret text, p_user uuid, p_date date, p_team text, p_remaining integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.push_assert(p_secret);
  insert into public.service_reports (user_id, service_date, team, remaining) values (p_user, p_date, p_team, least(p_remaining, 32000))
    on conflict (user_id, service_date, team) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Second (et dernier) rappel du bilan : 10 minutes après le premier, s'il n'a pas été ouvert. Une seule fois.
create or replace function public.push_bilan_reminders(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_gap integer := coalesce((select value from public.app_config where key = 'bilan_reminder_min'), 10);
  v_out jsonb;
begin
  perform public.push_assert(p_secret);
  with due as (
    select r.user_id, r.service_date, r.team from public.service_reports r
     where r.reminded_at is null and r.opened_at is null and r.sent_at <= now() - make_interval(mins => v_gap)
       for update of r skip locked
  ), upd as (
    update public.service_reports r set reminded_at = now() from due
     where r.user_id = due.user_id and r.service_date = due.service_date and r.team = due.team
    returning r.user_id, r.service_date, r.team
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'service_date', u.service_date, 'team', u.team,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_out from upd u;
  return v_out;
end;
$$;

-- Notifications à envoyer : partages, « Prénom s'en occupe », et la boîte d'envoi (refus, transmissions).
-- Les transmissions sans réponse sont d'abord clôturées. Chaque notification n'est renvoyée qu'une fois.
-- ------------------------------------------------------------------- droits ---
revoke all on function public.is_transferred_to_me(uuid) from public, anon;
grant execute on function public.is_transferred_to_me(uuid) to authenticated;
revoke all on function public.can_act_on_task(uuid) from public, anon;
grant execute on function public.can_act_on_task(uuid) to authenticated;

revoke all on function public.my_outcomes(date) from public, anon;
revoke all on function public.next_team_members(date, text) from public, anon;
revoke all on function public.transfer_respond(uuid, boolean) from public, anon;
revoke all on function public.transfers_overview(date) from public, anon;
revoke all on function public.bilan_open(date) from public, anon;
grant execute on function public.my_outcomes(date) to authenticated;
grant execute on function public.next_team_members(date, text) to authenticated;
grant execute on function public.transfer_respond(uuid, boolean) to authenticated;
grant execute on function public.transfers_overview(date) to authenticated;
grant execute on function public.bilan_open(date) to authenticated;

revoke all on function public.push_bilan_claim(text, uuid, date, text, integer) from public;
revoke all on function public.push_bilan_reminders(text) from public;
grant execute on function public.push_bilan_claim(text, uuid, date, text, integer) to anon, authenticated;
grant execute on function public.push_bilan_reminders(text) to anon, authenticated;

-- =============================================================================
--  MODE TEST (réservé au responsable) : données de test, diagnostic, anomalies
--  (remplace tasks_insert_own / tasks_select, share_task, transfer_send, push_tick_data, push_claim,
--   push_followups, push_notices, push_purge)
-- =============================================================================
-- ------------------------------------------------------------------ données de test ---
-- Toute tâche créée par un test est marquée is_test = true. Tout le reste (partages, historique, transmissions,
-- notifications en attente…) dépend d'une tâche : le nettoyage supprime la tâche, le reste part avec elle.
alter table public.tasks add column if not exists is_test boolean not null default false;
create index if not exists tasks_is_test_idx on public.tasks (user_id) where is_test;
alter table public.push_outbox add column if not exists is_test boolean not null default false;

-- Le compte de test désigné par le responsable (un seul) : c'est le SEUL autre compte qui peut voir ou recevoir une
-- tâche de test, et le seul autre compte vers lequel une notification de test peut partir.
create table if not exists public.test_config (
  id         boolean primary key default true check (id),
  test_user  uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.test_config (id) values (true) on conflict do nothing;

-- État du planificateur (une seule ligne), mis à jour à chaque passage de /api/push/tick.
create table if not exists public.planner_state (
  id           boolean primary key default true check (id),
  last_run_at  timestamptz,
  last_ok_at   timestamptz,
  last_error   text,
  last_result  jsonb,
  runs         bigint not null default 0,
  sent_total   bigint not null default 0,
  failed_total bigint not null default 0
);
insert into public.planner_state (id) values (true) on conflict do nothing;

-- Journal d'anomalies (échec d'envoi, abonnement expiré, incohérence…).
create table if not exists public.anomalies (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  kind    text not null,
  detail  text,
  is_test boolean not null default false
);
create index if not exists anomalies_at_idx on public.anomalies (at desc);

alter table public.test_config   enable row level security;
alter table public.planner_state enable row level security;
alter table public.anomalies     enable row level security;
revoke all on public.test_config, public.planner_state, public.anomalies from anon, authenticated;

create or replace function public.test_user_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select test_user from public.test_config where id;
$$;
create or replace function public.test_guard() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
end;
$$;
-- Suis-je le compte de test désigné ? (booléen sur MOI seulement : on ne révèle jamais l'identifiant du compte de test.)
create or replace function public.is_test_viewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_config where id and test_user = auth.uid());
$$;
revoke all on function public.test_user_id(), public.test_guard() from public, anon, authenticated;
revoke all on function public.is_test_viewer() from public, anon;
grant execute on function public.is_test_viewer() to authenticated;

-- ------------------------------------------------------------ règles d'accès (RLS) ---
-- Seul un responsable peut créer une tâche de test.
drop policy if exists tasks_insert_own on public.tasks;
create policy tasks_insert_own on public.tasks for insert to authenticated
  with check (user_id = auth.uid() and assigned_by is null and (not is_test or public.is_manager()));

-- Une tâche de test n'est lisible que par son propriétaire (le responsable) et le compte de test désigné.
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (
    (user_id = auth.uid() or public.is_shared_with_me(id) or public.is_transferred_to_me(id))
    and (not is_test or user_id = auth.uid() or public.is_test_viewer())
  );

-- L'expéditeur / le responsable : les notifications de la boîte d'envoi gardent la marque « test ».
create or replace function public.mark_outbox_test() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.is_test := coalesce((select is_test from public.tasks where id = new.task_id), false);
  return new;
end;
$$;
drop trigger if exists push_outbox_mark_test on public.push_outbox;
create trigger push_outbox_mark_test before insert on public.push_outbox for each row execute function public.mark_outbox_test();
revoke all on function public.mark_outbox_test() from public, anon, authenticated;

-- Réserve un rappel pour une personne : vrai la première fois (la seule qui enverra), faux ensuite. Partagé avec les tests.
create or replace function public.claim_occurrence(p_user uuid, p_task uuid, p_date date, p_slot timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.task_occurrences (task_id, user_id, slot_at, service_date) values (p_task, p_user, p_slot, p_date)
    on conflict (task_id, user_id, slot_at) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke all on function public.claim_occurrence(uuid, uuid, date, timestamptz) from public, anon, authenticated;

create or replace function public.push_claim(p_secret text, p_user uuid, p_task uuid, p_date date, p_slot timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  return public.claim_occurrence(p_user, p_task, p_date, p_slot);
end;
$$;

-- Relances et tâches reportées. Même code pour le vrai planificateur (p_test = false, délai de la config) et pour les
-- tests (p_test = true : seulement les tâches is_test, délai accéléré en secondes).
create or replace function public.followups_run(p_delay interval, p_max integer, p_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_relances jsonb;
  v_postponed jsonb;
begin
  -- nettoyage : cochées, refusées / transmises / abandonnées, prises par un collègue, trop anciennes, plafond atteint
  update public.task_occurrences o set status = 'done', updated_at = now()
   where o.status in ('sent', 'seen', 'taken', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and exists (select 1 from public.task_done d where d.task_id = o.task_id and d.user_id = o.user_id and d.service_date = o.service_date);
  update public.task_occurrences o set status = 'dropped', reason = 'outcome', updated_at = now()
   where o.status in ('sent', 'seen', 'taken', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and exists (select 1 from public.task_outcomes x where x.task_id = o.task_id and x.user_id = o.user_id and x.service_date = o.service_date);
  update public.task_occurrences o set status = 'dropped', reason = 'taken_by_other', updated_at = now()
   where o.status in ('sent', 'seen', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and exists (select 1 from public.task_claims c where c.task_id = o.task_id and c.service_date = o.service_date and c.user_id <> o.user_id);
  update public.task_occurrences o set status = 'dropped', reason = 'expired', updated_at = now()
   where o.status = 'sent' and o.last_sent_at < now() - interval '3 hours'
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test;
  update public.task_occurrences o set status = 'dropped', reason = 'max', updated_at = now()
   where o.status = 'sent' and o.reminders >= p_max and o.last_sent_at <= now() - p_delay
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test;

  -- relances : seulement les rappels « envoyés » sans signe de vie. Une tâche « vue » ou « reportée » n'est JAMAIS relancée.
  with due as (
    select o.task_id, o.user_id, o.slot_at from public.task_occurrences o
      join public.tasks t on t.id = o.task_id
      join public.settings st on st.user_id = o.user_id
     where o.status = 'sent' and o.reminders < p_max and o.last_sent_at <= now() - p_delay
       and t.is_test = p_test and not t.paused and st.notify
       and (p_test or exists (select 1 from public.push_subscriptions ps where ps.user_id = o.user_id))
       for update of o skip locked
  ), upd as (
    update public.task_occurrences o set reminders = o.reminders + 1, last_sent_at = now(), updated_at = now()
      from due where o.task_id = due.task_id and o.user_id = due.user_id and o.slot_at = due.slot_at
    returning o.task_id, o.user_id, o.service_date, o.reminders
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'task_id', u.task_id, 'service_date', u.service_date, 'n', u.reminders, 'title', t.title,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_relances from upd u join public.tasks t on t.id = u.task_id;

  -- tâches reportées arrivées à échéance (et tâches transmises dont l'équipe commence)
  with due as (
    select o.task_id, o.user_id, o.slot_at, o.reason as why from public.task_occurrences o
      join public.tasks t on t.id = o.task_id
      join public.settings st on st.user_id = o.user_id
     where o.status = 'postponed' and o.postponed_until <= now() and t.is_test = p_test and not t.paused and st.notify
       and (p_test or exists (select 1 from public.push_subscriptions ps where ps.user_id = o.user_id))
       for update of o skip locked
  ), upd as (
    update public.task_occurrences o set status = 'sent', reminders = 0, last_sent_at = now(), postponed_until = null, updated_at = now()
      from due where o.task_id = due.task_id and o.user_id = due.user_id and o.slot_at = due.slot_at
    returning o.task_id, o.user_id, o.service_date, due.why as why
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'task_id', u.task_id, 'service_date', u.service_date, 'title', t.title, 'why', u.why,
           'who', (select p.prenom from public.task_transfers x join public.profiles p on p.id = x.from_user
                    where x.task_id = u.task_id and x.to_user = u.user_id and x.target_date = u.service_date and x.status = 'accepted' limit 1),
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_postponed from upd u join public.tasks t on t.id = u.task_id;

  return jsonb_build_object('relances', v_relances, 'postponed', v_postponed);
end;
$$;
revoke all on function public.followups_run(interval, integer, boolean) from public, anon, authenticated;

create or replace function public.push_followups(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  return public.followups_run(
    make_interval(mins => coalesce((select value from public.app_config where key = 'relance_delay_min'), 5)),
    coalesce((select value from public.app_config where key = 'relance_max'), 6),
    false);
end;
$$;


create or replace function public.push_notices(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  return public.notices_run(false);
end;
$$;

-- Passage du planificateur : date, résultat, compteurs (utilisé par /api/push/tick, vu dans le mode test).
create or replace function public.push_heartbeat(p_secret text, p_result jsonb, p_error text, p_delivered integer, p_failed integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  update public.planner_state set
    last_run_at = now(),
    last_ok_at = case when p_error is null then now() else last_ok_at end,
    last_error = left(p_error, 300),
    last_result = p_result,
    runs = runs + 1,
    sent_total = sent_total + greatest(coalesce(p_delivered, 0), 0),
    failed_total = failed_total + greatest(coalesce(p_failed, 0), 0)
  where id;
end;
$$;

-- Anomalie détectée par le planificateur (échec d'envoi, abonnement expiré…).
create or replace function public.push_log_anomaly(p_secret text, p_kind text, p_user uuid, p_detail text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  insert into public.anomalies (kind, user_id, detail) values (left(p_kind, 60), p_user, left(p_detail, 300));
  delete from public.anomalies where id in (select id from public.anomalies order by id desc offset 500);
end;
$$;

create or replace function public.push_purge(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  delete from public.push_sent where sent_at < now() - interval '3 days';
  delete from public.task_occurrences where first_sent_at < now() - interval '3 days';
  delete from public.task_progress where service_date < current_date - 3;
  delete from public.task_claims where service_date < current_date - 3;
  delete from public.push_outbox where sent_at is not null and sent_at < now() - interval '3 days';
  delete from public.service_reports where service_date < current_date - 7;
  delete from public.task_events where created_at < now() - interval '30 days';
  delete from public.task_outcomes where service_date < current_date - 30;
  delete from public.task_transfers where target_date < current_date - 30;
  delete from public.anomalies where at < now() - interval '30 days';
end;
$$;

-- ========================================================== fonctions du MODE TEST (responsable seulement) ===
-- Chacune commence par test_guard() : un caissier reçoit « réservé au responsable » (42501).

-- État en direct : heure du serveur, planificateur, notifications en attente, compte de test.
create or replace function public.test_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tu uuid; v_name text;
begin
  perform public.test_guard();
  v_tu := public.test_user_id();
  select prenom into v_name from public.profiles where id = v_tu;
  return jsonb_build_object(
    'server_now', now(),
    'planner', (select to_jsonb(p) - 'id' from public.planner_state p where id),
    'pending', jsonb_build_object(
      'outbox', (select count(*) from public.push_outbox where sent_at is null and not is_test),
      'postponed_due', (select count(*) from public.task_occurrences o join public.tasks t on t.id = o.task_id where o.status = 'postponed' and o.postponed_until <= now() and not t.is_test),
      'relances_due', (select count(*) from public.task_occurrences o join public.tasks t on t.id = o.task_id where o.status = 'sent' and not t.is_test and o.last_sent_at <= now() - interval '5 minutes'),
      'transfers', (select count(*) from public.task_transfers where status = 'pending')),
    'subs', jsonb_build_object('mine', (select count(*) from public.push_subscriptions where user_id = auth.uid()), 'test', (select count(*) from public.push_subscriptions where user_id = v_tu)),
    'test_user', case when v_tu is null then null else jsonb_build_object('id', v_tu, 'prenom', v_name) end,
    'test_tasks', (select count(*) from public.tasks where is_test),
    'anomalies', (select count(*) from public.anomalies)
  );
end;
$$;

-- Désigner (ou retirer, avec null) le compte de test, par son email. Doit être un caissier existant.
create or replace function public.test_set_account(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text;
begin
  perform public.test_guard();
  if p_email is null or btrim(p_email) = '' then
    update public.test_config set test_user = null, updated_at = now() where id;
    return jsonb_build_object('ok', true, 'test_user', null);
  end if;
  select id, prenom into v_id, v_name from public.profiles where lower(email) = lower(btrim(p_email)) and role = 'caissier' and id <> auth.uid();
  if v_id is null then raise exception 'aucun caissier avec cet email' using errcode = 'P0001'; end if;
  update public.test_config set test_user = v_id, updated_at = now() where id;
  return jsonb_build_object('ok', true, 'test_user', jsonb_build_object('id', v_id, 'prenom', v_name));
end;
$$;

-- Abonnements push vers lesquels une notification de TEST peut partir : les miens, ou ceux du compte de test. Jamais d'autres.
create or replace function public.test_target_subs(p_target text) returns table (endpoint text, p256dh text, auth_key text)
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid;
begin
  perform public.test_guard();
  if p_target = 'self' then v_uid := auth.uid();
  elsif p_target = 'test' then
    v_uid := public.test_user_id();
    if v_uid is null then raise exception 'aucun compte de test désigné' using errcode = 'P0001'; end if;
  else raise exception 'cible invalide' using errcode = '22023';
  end if;
  return query select s.endpoint, s.p256dh, s.auth_key from public.push_subscriptions s where s.user_id = v_uid;
end;
$$;

-- Une occurrence « envoyée » pour une tâche de test (comme le ferait le planificateur), pour MOI ou le compte de test.
create or replace function public.test_sim_occurrence(p_task uuid, p_user uuid, p_date date, p_slot timestamptz default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  if p_user is distinct from auth.uid() and p_user is distinct from public.test_user_id() then raise exception 'utilisateur non autorisé pour un test' using errcode = '42501'; end if;
  return public.claim_occurrence(p_user, p_task, p_date, coalesce(p_slot, date_trunc('second', now())));
end;
$$;

-- Fait « vieillir » les occurrences et transmissions d'une tâche de test (accélère le temps sans attendre).
create or replace function public.test_age(p_task uuid, p_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  update public.task_occurrences set
    last_sent_at = last_sent_at - make_interval(secs => p_seconds),
    first_sent_at = first_sent_at - make_interval(secs => p_seconds),
    postponed_until = postponed_until - make_interval(secs => p_seconds)
  where task_id = p_task;
  update public.task_transfers set expires_at = expires_at - make_interval(secs => p_seconds) where task_id = p_task;
end;
$$;

-- Relances sur les tâches de TEST uniquement, avec un délai accéléré (en secondes).
create or replace function public.test_followups(p_delay_seconds integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.followups_run(make_interval(secs => greatest(p_delay_seconds, 1)), coalesce((select value from public.app_config where key = 'relance_max'), 6), true);
end;
$$;

-- Notifications de partage / « s'en occupe » / transmissions des tâches de TEST uniquement.
create or replace function public.test_notices() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.notices_run(true);
end;
$$;

-- Verrou anti-doublon : réserver deux fois le même créneau doit refuser la seconde fois.
create or replace function public.test_claim(p_task uuid, p_user uuid, p_date date, p_slot timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.test_sim_occurrence(p_task, p_user, p_date, p_slot);
end;
$$;

-- Agir comme le COMPTE DE TEST (jamais comme un autre) sur une tâche de test : seules ces actions sont possibles.
create or replace function public.test_as(p_action text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  tu uuid := public.test_user_id();
  v_task uuid := nullif(p_args ->> 'task', '')::uuid;
  v_out jsonb;
begin
  perform public.test_guard();
  if tu is null then raise exception 'aucun compte de test désigné' using errcode = 'P0001'; end if;
  if p_action not in ('tasks', 'shared_with_me', 'transfers', 'respond_share', 'occ_act', 'transfer_respond', 'status') then
    raise exception 'action de test inconnue' using errcode = '22023';
  end if;
  -- toute action visant une tâche doit viser une tâche de TEST
  if v_task is not null and not exists (select 1 from public.tasks where id = v_task and is_test) then
    raise exception 'ce n''est pas une tâche de test' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', tu::text, true);
  begin
    if p_action = 'tasks' then
      -- mêmes fonctions que la règle d'accès « tasks_select » (une fonction security definer ne passe pas par la RLS)
      v_out := (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'user_id', t.user_id)), '[]'::jsonb)
                  from public.tasks t
                 where (t.user_id = tu or public.is_shared_with_me(t.id) or public.is_transferred_to_me(t.id))
                   and (not t.is_test or t.user_id = tu or tu = public.test_user_id()));
    elsif p_action = 'shared_with_me' then
      v_out := (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.shared_with_me() s);
    elsif p_action = 'transfers' then
      v_out := (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.transfers_overview(current_date - 3) x);
    elsif p_action = 'respond_share' then
      perform public.respond_share(v_task, (p_args ->> 'accept')::boolean);
      v_out := jsonb_build_object('ok', true);
    elsif p_action = 'occ_act' then
      v_out := public.occ_act(v_task, (p_args ->> 'date')::date, p_args ->> 'action', coalesce((p_args ->> 'minutes')::int, 10), p_args ->> 'reason');
    elsif p_action = 'transfer_respond' then
      v_out := public.transfer_respond((p_args ->> 'id')::uuid, (p_args ->> 'accept')::boolean);
    else
      v_out := public.my_status(v_task, (p_args ->> 'date')::date);
    end if;
  exception when others then
    perform set_config('request.jwt.claim.sub', me::text, true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', me::text, true);
  return coalesce(v_out, 'null'::jsonb);
end;
$$;

-- Tout ce que la base sait d'une tâche de test (pour vérifier les changements de statut).
create or replace function public.test_inspect(p_task uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  return jsonb_build_object(
    'occurrences', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'status', status, 'reminders', reminders, 'reason', reason, 'postponed_until', postponed_until, 'service_date', service_date) order by first_sent_at), '[]'::jsonb) from public.task_occurrences where task_id = p_task),
    'outcomes', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'status', status, 'reason', reason, 'service_date', service_date)), '[]'::jsonb) from public.task_outcomes where task_id = p_task),
    'done', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'service_date', service_date)), '[]'::jsonb) from public.task_done where task_id = p_task),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'service_date', service_date)), '[]'::jsonb) from public.task_claims where task_id = p_task),
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('recipient_id', recipient_id, 'status', status)), '[]'::jsonb) from public.task_shares where task_id = p_task),
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to_user', to_user, 'status', status, 'whole_team', whole_team) order by created_at), '[]'::jsonb) from public.task_transfers where task_id = p_task),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'action', action, 'actor_id', actor_id, 'detail', detail, 'at', created_at) order by id), '[]'::jsonb) from public.task_events where task_id = p_task),
    'outbox', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'kind', kind, 'sent', sent_at is not null, 'is_test', is_test) order by id), '[]'::jsonb) from public.push_outbox where task_id = p_task)
  );
end;
$$;

-- « Nettoyer les données de test » : supprime les tâches de test (et tout ce qui en dépend) et les anomalies de test.
create or replace function public.test_cleanup() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_tasks integer; n_anom integer;
begin
  perform public.test_guard();
  delete from public.tasks where is_test;
  get diagnostics n_tasks = row_count;
  delete from public.anomalies where is_test;
  get diagnostics n_anom = row_count;
  return jsonb_build_object('tasks', n_tasks, 'anomalies', n_anom);
end;
$$;

-- Journal d'anomalies : écrire (tests), lire, effacer.
create or replace function public.test_log(p_kind text, p_detail text, p_user uuid default null, p_is_test boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  insert into public.anomalies (kind, user_id, detail, is_test) values (left(p_kind, 60), coalesce(p_user, auth.uid()), left(p_detail, 300), coalesce(p_is_test, true));
end;
$$;

create or replace function public.test_anomalies(p_limit integer default 100) returns table (id bigint, at timestamptz, prenom text, kind text, detail text, is_test boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return query select a.id, a.at, p.prenom, a.kind, a.detail, a.is_test from public.anomalies a left join public.profiles p on p.id = a.user_id order by a.id desc limit least(greatest(p_limit, 1), 300);
end;
$$;

create or replace function public.test_clear_anomalies() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.test_guard();
  delete from public.anomalies;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Recherche d'incohérences dans les données réelles (relance qui ne s'arrête pas, statut incohérent, transmission oubliée…).
-- Les nouvelles trouvailles sont écrites dans le journal (sans doublon sur 1 heure).
create or replace function public.test_scan() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_found jsonb := '[]'::jsonb; v_max integer := coalesce((select value from public.app_config where key = 'relance_max'), 6);
begin
  perform public.test_guard();
  for r in
    select 'relance_sans_fin'::text as kind, o.user_id, format('« %s » : %s relances, toujours active', t.title, o.reminders) as detail
      from public.task_occurrences o join public.tasks t on t.id = o.task_id
     where o.status = 'sent' and o.reminders > v_max and not t.is_test
    union all
    select 'relance_apres_action', o.user_id, format('« %s » : tâche faite ou refusée mais rappel encore actif depuis %s min', t.title, (extract(epoch from now() - o.last_sent_at) / 60)::int)
      from public.task_occurrences o join public.tasks t on t.id = o.task_id
     where o.status = 'sent' and not t.is_test and o.last_sent_at < now() - interval '15 minutes'
       and (exists (select 1 from public.task_done d where d.task_id = o.task_id and d.user_id = o.user_id and d.service_date = o.service_date)
            or exists (select 1 from public.task_outcomes x where x.task_id = o.task_id and x.user_id = o.user_id and x.service_date = o.service_date))
    union all
    select 'transmission_sans_statut', x.user_id, format('« %s » : marquée transmise mais aucune transmission en cours', t.title)
      from public.task_outcomes x join public.tasks t on t.id = x.task_id
     where x.status = 'handed' and not t.is_test
       and not exists (select 1 from public.task_transfers tr where tr.task_id = x.task_id and tr.from_user = x.user_id and tr.service_date = x.service_date and tr.status in ('pending', 'accepted'))
    union all
    select 'transmission_non_cloturee', tr.from_user, format('« %s » : transmission sans réponse depuis plus de 10 min après le délai', t.title)
      from public.task_transfers tr join public.tasks t on t.id = tr.task_id
     where tr.status = 'pending' and not t.is_test and tr.expires_at < now() - interval '10 minutes'
    union all
    select 'notification_bloquee', b.user_id, format('« %s » : notification (%s) en attente depuis plus de 10 min', t.title, b.kind)
      from public.push_outbox b join public.tasks t on t.id = b.task_id
     where b.sent_at is null and not b.is_test and b.created_at < now() - interval '10 minutes'
  loop
    if not exists (select 1 from public.anomalies a where a.kind = r.kind and a.detail = r.detail and a.at > now() - interval '1 hour') then
      insert into public.anomalies (kind, user_id, detail) values (r.kind, r.user_id, r.detail);
    end if;
    v_found := v_found || jsonb_build_object('kind', r.kind, 'detail', r.detail);
  end loop;
  return v_found;
end;
$$;

-- ------------------------------------------------------------------- droits ---

revoke all on function public.test_status(), public.test_target_subs(text), public.test_cleanup(), public.test_clear_anomalies(), public.test_scan(),
  public.test_notices(), public.test_inspect(uuid), public.test_as(text, jsonb), public.test_followups(integer), public.test_age(uuid, integer),
  public.test_claim(uuid, uuid, date, timestamptz), public.test_sim_occurrence(uuid, uuid, date, timestamptz), public.test_set_account(text),
  public.test_log(text, text, uuid, boolean), public.test_anomalies(integer) from public, anon;
grant execute on function public.test_status(), public.test_target_subs(text), public.test_cleanup(), public.test_clear_anomalies(), public.test_scan(),
  public.test_notices(), public.test_inspect(uuid), public.test_as(text, jsonb), public.test_followups(integer), public.test_age(uuid, integer),
  public.test_claim(uuid, uuid, date, timestamptz), public.test_sim_occurrence(uuid, uuid, date, timestamptz), public.test_set_account(text),
  public.test_log(text, text, uuid, boolean), public.test_anomalies(integer) to authenticated;

revoke all on function public.push_claim(text, uuid, uuid, date, timestamptz) from public;
revoke all on function public.push_followups(text) from public;
revoke all on function public.push_notices(text) from public;
revoke all on function public.push_purge(text) from public;
revoke all on function public.push_heartbeat(text, jsonb, text, integer, integer) from public;
revoke all on function public.push_log_anomaly(text, text, uuid, text) from public;
grant execute on function public.push_claim(text, uuid, uuid, date, timestamptz) to anon, authenticated;
grant execute on function public.push_followups(text) to anon, authenticated;
grant execute on function public.push_notices(text) to anon, authenticated;
grant execute on function public.push_purge(text) to anon, authenticated;
grant execute on function public.push_heartbeat(text, jsonb, text, integer, integer) to anon, authenticated;
grant execute on function public.push_log_anomaly(text, text, uuid, text) to anon, authenticated;

-- =============================================================================
--  RÔLES ET PLANNING : seul le responsable crée / modifie / supprime les tâches ; chaque caissier remplit son planning
--  et reçoit ses tâches d'après ce planning ; suivi du service pour le responsable.
--  (remplace les règles d'accès aux tâches et les fonctions partage / occ_act / transfer_send / push_tick_data / notices_run)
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

-- Qui TRAVAILLE en salle : les caissiers ET le responsable (il est aussi caissier : il a son planning et reçoit ses tâches).
create or replace function public.is_worker(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = uid and role in ('caissier', 'responsable'));
$$;
revoke all on function public.is_worker(uuid) from public, anon;
grant execute on function public.is_worker(uuid) to authenticated;

-- Collègues de la prochaine équipe : ceux dont le planning DU JOUR (exception, sinon semaine type) indique cette équipe.
create or replace function public.next_team_members(p_date date, p_team text) returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom
    from public.profiles p
   where auth.uid() is not null and p.role in ('caissier', 'responsable') and p.id <> auth.uid()
     and public.plan_letter(p.id, p_date) = case p_team when 'jour' then 'J' when 'soir' then 'S' else '?' end
   order by p.prenom;
$$;

-- Un caissier reçoit la tâche CE JOUR-LÀ si : elle tombe ce jour, elle le vise (ou vise son équipe d'après SON planning
-- du jour), et ce n'est pas un repos. Planning non rempli = aucune tâche.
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
      join public.profiles c on c.role in ('caissier', 'responsable')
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
     where c.role in ('caissier', 'responsable')
     order by c.prenom, d;
end;
$$;

-- Le responsable corrige le planning d'un caissier (erreur de saisie) : un jour précis (null = retire l'exception) ou la semaine type.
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

-- =============================================================================
--  CORRECTIF « cocher une tâche » + journal d'erreurs de l'application
-- =============================================================================

-- 1) Droit de mise à jour limité aux 3 colonnes de la clé (la policy task_done_own filtre toujours « mes lignes »).
grant update (task_id, service_date, user_id) on public.task_done to authenticated;

-- 2) Journal d'erreurs côté application : chaque utilisateur connecté peut y noter une erreur d'enregistrement
--    (code, message, tâche…). Visible dans Mode test → Journal d'anomalies. Limité à 30 lignes / heure / personne.
create or replace function public.log_client_error(p_kind text, p_detail text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  if (select count(*) from public.anomalies where user_id = auth.uid() and kind like 'app_%' and at > now() - interval '1 hour') >= 30 then return; end if;
  insert into public.anomalies (kind, user_id, detail, is_test)
    values ('app_' || left(regexp_replace(coalesce(p_kind, 'erreur'), '[^a-z0-9_]', '', 'gi'), 50), auth.uid(), left(coalesce(p_detail, ''), 300), false);
end;
$$;
revoke all on function public.log_client_error(text, text) from public, anon;
grant execute on function public.log_client_error(text, text) to authenticated;

-- =============================================================================
--  CORRECTIF « activer les notifications » (enregistrement d'un appareil)
-- =============================================================================

-- 1) Répare aussi l'app déjà installée : droit de modifier user_id / endpoint (la policy push_own limite toujours à MES lignes).
grant update (user_id, endpoint, p256dh, auth_key) on public.push_subscriptions to authenticated;

-- 2) Enregistrement d'un appareil par une fonction : l'appareil appartient à la personne connectée maintenant
--    (téléphone prêté / changement de compte inclus), les clés sont mises à jour si elles ont changé.
create or replace function public.push_register(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 2000 or coalesce(length(p_p256dh), 0) not between 1 and 500 or coalesce(length(p_auth), 0) not between 1 and 500 then
    raise exception 'abonnement invalide' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key;
end;
$$;
revoke all on function public.push_register(text, text, text) from public, anon;
grant execute on function public.push_register(text, text, text) to authenticated;

-- =============================================================================
--  FIN DE SERVICE : bilan enregistré automatiquement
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

-- =============================================================================
--  MA PAIE (strictement personnelle : aucune exception pour le responsable)
-- =============================================================================

-- 1) Réglages de paie (un par personne) : taux horaire et prime par livraison, en centimes.
create table if not exists public.pay_settings (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  hourly_cents   integer not null default 0   check (hourly_cents between 0 and 100000),
  delivery_cents integer not null default 100 check (delivery_cents between 0 and 100000),   -- 1,00 € par défaut
  updated_at     timestamptz not null default now()
);

-- 2) Saisies d'heures. Le taux et la prime APPLIQUÉS sont enregistrés sur chaque saisie : changer son taux plus tard ne
--    recalcule jamais le passé. Les instants sont exacts (heure de Paris, été / hiver compris) ; work_date = journée de service
--    (date de début : une fin après minuit reste rattachée à la veille).
create table if not exists public.pay_shifts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  work_date    date not null,
  start_at     timestamptz not null,
  end_at       timestamptz not null,
  break_min    integer not null default 0 check (break_min between 0 and 600),   -- pause non payée
  deliveries   integer not null default 0 check (deliveries between 0 and 999),
  note         text check (note is null or length(note) <= 200),
  rate_cents   integer not null check (rate_cents between 0 and 100000),          -- taux horaire appliqué (centimes / h)
  bonus_cents  integer not null check (bonus_cents between 0 and 100000),         -- prime par livraison appliquée
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint pay_shifts_order check (end_at > start_at),
  constraint pay_shifts_max16h check (end_at - start_at <= interval '16 hours'),   -- sécurité : jamais plus de 16 h d'un coup
  constraint pay_shifts_break check (break_min * 60 < extract(epoch from (end_at - start_at)))
);
create index if not exists pay_shifts_user_date_idx on public.pay_shifts (user_id, work_date);

-- 3) Avances (plusieurs possibles le même jour).
create table if not exists public.pay_advances (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  advance_date  date not null,
  amount_cents  integer not null check (amount_cents > 0 and amount_cents <= 10000000),
  note          text check (note is null or length(note) <= 200),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists pay_advances_user_date_idx on public.pay_advances (user_id, advance_date);

-- 4) Sécurité : lignes protégées, et chacun ne voit QUE les siennes. Aucune exception, pour personne.
alter table public.pay_settings enable row level security;
alter table public.pay_shifts   enable row level security;
alter table public.pay_advances enable row level security;

drop policy if exists pay_settings_own on public.pay_settings;
create policy pay_settings_own on public.pay_settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists pay_shifts_own on public.pay_shifts;
create policy pay_shifts_own on public.pay_shifts for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists pay_advances_own on public.pay_advances;
create policy pay_advances_own on public.pay_advances for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Droits : le propriétaire (user_id) ne peut jamais être changé ; rien pour « anon ».
revoke all on public.pay_settings, public.pay_shifts, public.pay_advances from public, anon, authenticated;
grant select on public.pay_settings to authenticated;
grant select, insert, delete on public.pay_shifts, public.pay_advances to authenticated;
grant update (work_date, start_at, end_at, break_min, deliveries, note, rate_cents, bonus_cents, updated_at) on public.pay_shifts to authenticated;
grant update (advance_date, amount_cents, note, updated_at) on public.pay_advances to authenticated;

-- 5) Réglages : enregistrés par une fonction (une ligne par personne, toujours la sienne).
create or replace function public.pay_save_settings(p_hourly_cents integer, p_delivery_cents integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  if p_hourly_cents is null or p_hourly_cents not between 0 and 100000 or p_delivery_cents is null or p_delivery_cents not between 0 and 100000 then
    raise exception 'montant invalide' using errcode = '22023';
  end if;
  insert into public.pay_settings (user_id, hourly_cents, delivery_cents, updated_at) values (auth.uid(), p_hourly_cents, p_delivery_cents, now())
    on conflict (user_id) do update set hourly_cents = excluded.hourly_cents, delivery_cents = excluded.delivery_cents, updated_at = now();
end;
$$;
revoke all on function public.pay_save_settings(integer, integer) from public, anon;
grant execute on function public.pay_save_settings(integer, integer) to authenticated;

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

-- =============================================================================
--  PLUSIEURS RESTAURANTS (étapes 1 à 3) : une seule app, chaque resto cloisonné
--  · restaurants : la fiche de chaque resto (nom, sigle, logo, couleurs, fuseau, horaires, relève, catégories)
--  · membres     : qui travaille où, avec quel rôle (responsable / caissier) ; une personne peut être dans plusieurs restos
--  · profiles.restaurant_id = le resto ACTIF de la personne ; profiles.role = son rôle DANS ce resto (copie tenue à jour)
--  · chaque donnée métier porte un restaurant_id, rempli automatiquement et impossible à changer ensuite
--  · toutes les règles d'accès et fonctions vérifient « membre de ce resto » : un resto ne voit jamais les données d'un autre
-- =============================================================================

-- ------------------------------------------------------------ 1) restaurants, membres, admins ---
create table if not exists public.restaurants (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  nom             text not null check (length(btrim(nom)) between 1 and 60),
  sigle           text not null default '#' check (length(sigle) between 1 and 6),       -- logo texte quand il n'y a pas d'image
  adresse         text check (adresse is null or length(adresse) <= 200),
  logo_url        text check (logo_url is null or length(logo_url) <= 500),
  couleurs        jsonb not null default '{}'::jsonb,
  fuseau          text not null default 'Europe/Paris',
  ouverture_min   smallint not null default 660 check (ouverture_min between 0 and 1439),   -- 11h00
  fin_service_min smallint not null default 120 check (fin_service_min between 0 and 1439), -- 02h00 (le lendemain si avant l'ouverture)
  prep_min        smallint not null default 630 check (prep_min between 0 and 1439),        -- 10h30 : premières tâches possibles
  releve_min      smallint not null default 1110 check (releve_min between 0 and 1439),     -- relève Jour → Soir (18h30)
  categories      text[] not null default array['Caisse', 'Salle', 'Stock', 'Hygiène', 'Autre'],
  par_defaut      boolean not null default false,   -- resto qui accueille les nouveaux comptes (en attendant les invitations)
  actif           boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists restaurants_un_seul_par_defaut on public.restaurants (par_defaut) where par_defaut;

create table if not exists public.membres (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  role          text not null default 'caissier' check (role in ('caissier', 'responsable')),
  actif         boolean not null default true,
  created_at    timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
create index if not exists membres_user_idx on public.membres (user_id);

-- Administrateurs de la plateforme : créent les restos (écran admin, plus tard). Ne lisent PAS les données des restos.
create table if not exists public.admins_plateforme (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Réglages chiffrés PAR RESTO (relances, délais…). Vide au départ : chaque resto utilise alors les valeurs communes d'app_config
-- (celles de #hb aujourd'hui) ; un resto pourra avoir les siennes (écran admin, étape 8).
create table if not exists public.restaurant_config (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  key           text not null,
  value         integer not null check (value >= 0),
  primary key (restaurant_id, key)
);
-- Compte de test du mode test, PAR RESTO (pour #hb, resto par défaut, l'ancienne table test_config reste utilisée).
create table if not exists public.restaurant_test_config (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  test_user     uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now()
);

alter table public.profiles add column if not exists restaurant_id uuid references public.restaurants (id) on delete set null;

-- #hb devient le premier resto, avec ses valeurs actuelles (rien n'est supprimé ni recréé).
insert into public.restaurants (slug, nom, sigle, adresse, couleurs, fuseau, ouverture_min, fin_service_min, prep_min, releve_min, par_defaut)
select 'hb', 'Hashtag Bangers', '#HB', '75 Grande Rue, Roubaix',
       '{"primary": "#ff1f6e", "primaryDeep": "#c80a4e", "primarySoft": "#ffe3ee", "ink": "#141414", "mute": "#62626b", "line": "#f0dde5", "canvas": "#fff8fb"}'::jsonb,
       'Europe/Paris', 660, 120, 630, coalesce((select value from public.app_config where key = 'handover_min'), 1110), true
 where not exists (select 1 from public.restaurants);

do $$
declare hb uuid := (select id from public.restaurants where par_defaut limit 1);
begin
  if hb is null then return; end if;
  -- (seulement les personnes qui ne sont encore membres d'aucun resto : rejouer la migration ne change rien)
  insert into public.membres (restaurant_id, user_id, role)
    select hb, p.id, p.role from public.profiles p where not exists (select 1 from public.membres m where m.user_id = p.id) on conflict do nothing;
  update public.profiles p set restaurant_id = hb
   where p.restaurant_id is null and exists (select 1 from public.membres m where m.user_id = p.id and m.restaurant_id = hb and m.actif);
  -- le(s) responsable(s) actuel(s) deviennent administrateurs de la plateforme
  if not exists (select 1 from public.admins_plateforme) then
    insert into public.admins_plateforme (user_id) select p.id from public.profiles p where p.role = 'responsable' on conflict do nothing;
  end if;
end $$;

-- ------------------------------------------------------------------- 2) fonctions d'aide ---
-- Resto ACTIF d'une personne (null si elle n'en a pas, ou si elle n'y est plus membre active).
create or replace function public.resto_of(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.restaurant_id from public.profiles p
   where p.id = p_user
     and exists (select 1 from public.membres m where m.user_id = p.id and m.restaurant_id = p.restaurant_id and m.actif);
$$;
create or replace function public.current_resto() returns uuid
language sql stable security definer set search_path = '' as $$
  select public.resto_of(auth.uid());
$$;
-- Rôle d'une personne dans SON resto actif.
create or replace function public.role_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.membres m join public.profiles p on p.id = m.user_id and p.restaurant_id = m.restaurant_id
   where m.user_id = p_user and m.actif;
$$;
-- Même resto que la personne connectée (toujours faux sans connexion ou sans resto).
create or replace function public.same_resto(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.resto_of(p_user) = public.current_resto(), false);
$$;
create or replace function public.default_resto() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.restaurants where par_defaut limit 1;
$$;
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins_plateforme where user_id = auth.uid());
$$;
-- Réglage chiffré d'un resto (puis l'ancienne valeur commune, puis la valeur par défaut).
create or replace function public.cfg(p_resto uuid, p_key text, p_default integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.restaurant_config where restaurant_id = p_resto and key = p_key),
                  (select value from public.app_config where key = p_key), p_default);
$$;
create or replace function public.handover_of(p_resto uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select releve_min from public.restaurants where id = p_resto),
                  (select value from public.app_config where key = 'handover_min'), 1110);
$$;

-- ------------------------------------------------ 3) rôle : membres ⇄ profiles (copie à jour) ---
create or replace function public.sync_profile_from_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_next record;
begin
  if tg_op = 'DELETE' or not new.actif then
    -- plus membre (ou désactivé) du resto actif : on passe à un autre resto dont il est membre, sinon plus aucun
    select m.restaurant_id, m.role into v_next from public.membres m
     where m.user_id = coalesce(new.user_id, old.user_id) and m.actif and m.restaurant_id <> coalesce(new.restaurant_id, old.restaurant_id)
     order by m.created_at limit 1;
    update public.profiles set restaurant_id = v_next.restaurant_id, role = coalesce(v_next.role, 'caissier')
     where id = coalesce(new.user_id, old.user_id) and restaurant_id = coalesce(new.restaurant_id, old.restaurant_id);
    return coalesce(new, old);
  end if;
  update public.profiles set role = new.role where id = new.user_id and restaurant_id = new.restaurant_id and role is distinct from new.role;
  update public.profiles set restaurant_id = new.restaurant_id, role = new.role where id = new.user_id and restaurant_id is null;
  return new;
end;
$$;
drop trigger if exists membres_sync_profile on public.membres;
create trigger membres_sync_profile after insert or update or delete on public.membres
  for each row execute function public.sync_profile_from_member();

-- La commande documentée « update public.profiles set role = 'responsable' where email = … » continue de marcher :
-- elle change le rôle dans le resto actif de la personne.
create or replace function public.sync_member_from_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.restaurant_id is not null and new.role is distinct from old.role then
    update public.membres set role = new.role where user_id = new.id and restaurant_id = new.restaurant_id and role is distinct from new.role;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_sync_member on public.profiles;
create trigger profiles_sync_member after update of role on public.profiles
  for each row execute function public.sync_member_from_profile();

-- Changer de resto actif : seulement vers un resto dont on est membre ; le rôle suit.
create or replace function public.profile_resto_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.restaurant_id is distinct from old.restaurant_id and new.restaurant_id is not null then
    select m.role into new.role from public.membres m where m.user_id = new.id and m.restaurant_id = new.restaurant_id and m.actif;
    if not found then raise exception 'pas membre de ce resto' using errcode = '42501'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_resto_guard on public.profiles;
create trigger profiles_resto_guard before update of restaurant_id on public.profiles
  for each row execute function public.profile_resto_guard();

-- Nouveau compte : il rejoint le resto « par défaut » comme caissier (les invitations par resto arrivent à l'étape 4).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := (select id from public.restaurants where par_defaut and actif limit 1);
begin
  insert into public.profiles (id, email, prenom, restaurant_id)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'prenom'), ''), 'Caissier'), 30),
    v_resto
  );
  insert into public.settings (user_id) values (new.id);
  if v_resto is not null then
    insert into public.membres (restaurant_id, user_id, role) values (v_resto, new.id, 'caissier') on conflict do nothing;
  end if;
  return new;
end;
$$;

-- ---------------------------------------- 4) restaurant_id sur chaque donnée métier (étape 2) ---
create or replace function public.set_resto_current() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.current_resto(), public.resto_of(new.user_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_from_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce((select restaurant_id from public.tasks where id = new.task_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_from_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.resto_of(new.user_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_outbox() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce((select restaurant_id from public.tasks where id = new.task_id), public.resto_of(new.user_id), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_anomaly() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.resto_of(new.user_id), public.current_resto(), new.restaurant_id);
  return new;
end;
$$;
create or replace function public.set_resto_from_mission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce((select restaurant_id from public.missions where id = new.mission_id), new.restaurant_id);
  return new;
end;
$$;
-- Une fois posé, le resto d'une ligne ne change plus (même par un appel direct à l'API).
create or replace function public.keep_resto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := old.restaurant_id;
  return new;
end;
$$;

do $$
declare
  hb uuid := (select id from public.restaurants where par_defaut limit 1);
  t record;
begin
  for t in select * from (values
      ('tasks', 'set_resto_current', true), ('missions', 'set_resto_current', true),
      ('task_done', 'set_resto_from_task', true), ('task_shares', 'set_resto_from_task', true), ('task_claims', 'set_resto_from_task', true),
      ('task_progress', 'set_resto_from_task', true), ('task_occurrences', 'set_resto_from_task', true), ('task_outcomes', 'set_resto_from_task', true),
      ('task_events', 'set_resto_from_task', true), ('task_transfers', 'set_resto_from_task', true),
      ('push_outbox', 'set_resto_outbox', true), ('service_reports', 'set_resto_from_user', true), ('service_closures', 'set_resto_from_user', true),
      ('planning_days', 'set_resto_from_user', true), ('planning_log', 'set_resto_from_user', true),
      ('mission_sends', 'set_resto_from_mission', true), ('anomalies', 'set_resto_anomaly', false)
    ) as x(tbl, fn, required)
  loop
    execute format('alter table public.%I add column if not exists restaurant_id uuid references public.restaurants (id) on delete cascade', t.tbl);
    if hb is not null then execute format('update public.%I set restaurant_id = %L where restaurant_id is null', t.tbl, hb); end if;
    if t.required then execute format('alter table public.%I alter column restaurant_id set not null', t.tbl); end if;
    execute format('create index if not exists %I on public.%I (restaurant_id)', t.tbl || '_resto_idx', t.tbl);
    execute format('drop trigger if exists %I on public.%I', t.tbl || '_set_resto', t.tbl);
    execute format('create trigger %I before insert on public.%I for each row execute function public.%I()', t.tbl || '_set_resto', t.tbl, t.fn);
    execute format('drop trigger if exists %I on public.%I', t.tbl || '_keep_resto', t.tbl);
    execute format('create trigger %I before update on public.%I for each row execute function public.keep_resto()', t.tbl || '_keep_resto', t.tbl);
  end loop;
end $$;

-- ------------------------------------------------------------- 5) droits des nouvelles tables ---
alter table public.restaurants            enable row level security;
alter table public.membres                enable row level security;
alter table public.admins_plateforme      enable row level security;
alter table public.restaurant_config      enable row level security;
alter table public.restaurant_test_config enable row level security;

drop policy if exists restaurants_select on public.restaurants;
create policy restaurants_select on public.restaurants for select to authenticated
  using (public.is_platform_admin() or exists (select 1 from public.membres m where m.restaurant_id = restaurants.id and m.user_id = auth.uid() and m.actif));
drop policy if exists membres_select on public.membres;
create policy membres_select on public.membres for select to authenticated
  using (user_id = auth.uid() or (public.is_manager() and restaurant_id = public.current_resto()));
drop policy if exists admins_select on public.admins_plateforme;
create policy admins_select on public.admins_plateforme for select to authenticated using (user_id = auth.uid());

revoke all on public.restaurants, public.membres, public.admins_plateforme, public.restaurant_config, public.restaurant_test_config from public, anon, authenticated;
grant select on public.restaurants, public.membres, public.admins_plateforme to authenticated;
-- (pas d'écriture directe : l'écran admin passera par des fonctions contrôlées, étape 8)

-- Resto d'une tâche, et « cette tâche est-elle dans MON resto ? »
create or replace function public.task_resto(p_task uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select restaurant_id from public.tasks where id = p_task;
$$;
create or replace function public.task_in_my_resto(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.task_resto(p_task) = public.current_resto(), false);
$$;

-- ---------------------------------------------- 6) qui est qui : toujours DANS le resto actif ---
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(auth.uid()) = 'responsable', false);
$$;
-- Caissier / travailleur / responsable : vrai seulement s'il est du MÊME resto que la personne connectée
-- (sans connexion — planificateur — on regarde seulement son rôle dans son resto actif).
create or replace function public.is_cashier(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(uid) = 'caissier', false) and (auth.uid() is null or public.same_resto(uid));
$$;
create or replace function public.is_worker(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(uid) in ('caissier', 'responsable'), false) and (auth.uid() is null or public.same_resto(uid));
$$;
create or replace function public.is_manager_id(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of(p_user) = 'responsable', false) and (auth.uid() is null or public.same_resto(p_user));
$$;

create or replace function public.owns_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks where id = p_task and user_id = auth.uid() and restaurant_id = public.current_resto());
$$;
create or replace function public.is_shared_with_me(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid());
$$;
create or replace function public.is_transferred_to_me(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid());
$$;
create or replace function public.can_act_on_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and (public.owns_task(p_task)
    or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted')
    or exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid() and status = 'accepted'));
$$;
create or replace function public.can_act_on_task_date(p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_in_my_resto(p_task) and (public.owns_task(p_task)
      or public.receives_task(auth.uid(), p_task, p_date)
      or exists (select 1 from public.task_shares where task_id = p_task and recipient_id = auth.uid() and status = 'accepted')
      or exists (select 1 from public.task_transfers where task_id = p_task and to_user = auth.uid() and status = 'accepted'));
$$;
-- Un caissier reçoit la tâche ce jour-là : tâche de SON resto actif, qui le vise ou vise son équipe d'après son planning.
create or replace function public.receives_task(p_user uuid, p_task uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_worker(p_user) and public.task_applies_on(p_task, p_date)
     and exists (
       select 1 from public.tasks t
        where t.id = p_task and not t.is_test and t.restaurant_id = public.resto_of(p_user)
          and (t.target_user is null or t.target_user = p_user)
          and case public.plan_letter(p_user, p_date)
                when 'J' then t.team in ('jour', 'both')
                when 'S' then t.team in ('soir', 'both')
                else false end
     );
$$;
create or replace function public.sees_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_cashier(auth.uid()) and exists (
    select 1 from public.tasks t
     where t.id = p_task and not t.archived and not t.is_test and t.restaurant_id = public.current_resto()
       and (t.target_user = auth.uid()
         or (t.target_user is null and case t.team
               when 'jour' then public.plan_has(auth.uid(), 'J')
               when 'soir' then public.plan_has(auth.uid(), 'S')
               else public.plan_has(auth.uid(), 'J') or public.plan_has(auth.uid(), 'S') end))
  );
$$;
-- Le planning d'une personne : celui de son resto actif.
create or replace function public.plan_letter(p_user uuid, p_date date) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select d.team from public.planning_days d where d.user_id = p_user and d.service_date = p_date and d.restaurant_id = public.resto_of(p_user)),
    (select nullif(substr(s.schedule, extract(isodow from p_date)::int, 1), '-') from public.settings s where s.user_id = p_user)
  );
$$;
create or replace function public.plan_has(p_user uuid, p_letter text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.settings s where s.user_id = p_user and position(p_letter in coalesce(s.schedule, '')) > 0)
      or exists (select 1 from public.planning_days d where d.user_id = p_user and d.team = p_letter and d.restaurant_id = public.resto_of(p_user));
$$;

-- Mode test : un compte de test PAR RESTO (#hb, resto par défaut, garde l'ancienne table test_config).
create or replace function public.test_user_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when public.current_resto() is null then null
    when public.current_resto() = public.default_resto() then
      (select c.test_user from public.test_config c where c.id and public.resto_of(c.test_user) = public.current_resto())
    else (select test_user from public.restaurant_test_config where restaurant_id = public.current_resto())
  end;
$$;
create or replace function public.is_test_viewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.test_user_id() = auth.uid(), false);
$$;

-- Relève : réglage du resto actif.
create or replace function public.get_handover() returns integer
language sql stable security definer set search_path = '' as $$
  select public.handover_of(public.current_resto());
$$;
create or replace function public.set_handover(p_min integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_min not in (1080, 1110) then raise exception 'relève invalide' using errcode = '22023'; end if;
  update public.restaurants set releve_min = p_min, updated_at = now() where id = public.current_resto();
end;
$$;

-- ----------------------------------------------------- 7) lectures : toujours dans MON resto ---
create or replace function public.shared_with_me() returns table (task_id uuid, owner_prenom text, status text, mode text)
language sql stable security definer set search_path = '' as $$
  select s.task_id, p.prenom, s.status, t.share_mode
    from public.task_shares s
    join public.tasks t on t.id = s.task_id
    join public.profiles p on p.id = t.user_id
   where s.recipient_id = auth.uid() and t.restaurant_id = public.current_resto();
$$;
create or replace function public.my_outcomes(p_since date) returns table (task_id uuid, service_date date, status text, reason text)
language sql stable security definer set search_path = '' as $$
  select o.task_id, o.service_date, o.status, o.reason from public.task_outcomes o
   where o.user_id = auth.uid() and o.service_date >= p_since and o.restaurant_id = public.current_resto();
$$;
create or replace function public.next_team_members(p_date date, p_team text) returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom
    from public.profiles p
   where auth.uid() is not null and p.id <> auth.uid() and p.restaurant_id = public.current_resto() and public.is_worker(p.id)
     and public.plan_letter(p.id, p_date) = case p_team when 'jour' then 'J' when 'soir' then 'S' else '?' end
   order by p.prenom;
$$;
create or replace function public.transfers_overview(p_since date)
returns table (id uuid, group_id uuid, task_id uuid, service_date date, target_date date, target_team text, from_user uuid, from_prenom text, to_user uuid, to_prenom text, whole_team boolean, message text, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.group_id, t.task_id, t.service_date, t.target_date, t.target_team, t.from_user, pf.prenom, t.to_user, pt.prenom, t.whole_team, t.message, t.status, t.created_at
    from public.task_transfers t
    join public.profiles pf on pf.id = t.from_user
    join public.profiles pt on pt.id = t.to_user
   where (t.from_user = auth.uid() or t.to_user = auth.uid()) and t.target_date >= p_since and t.restaurant_id = public.current_resto()
   order by t.created_at;
$$;
create or replace function public.colleagues() returns table (id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.prenom from public.profiles p
   where public.is_manager() and p.restaurant_id = public.current_resto() and public.is_cashier(p.id) and p.id <> auth.uid()
   order by p.prenom;
$$;
create or replace function public.claims_overview(p_dates date[])
returns table (task_id uuid, service_date date, user_id uuid, prenom text)
language sql stable security definer set search_path = '' as $$
  select c.task_id, c.service_date, c.user_id, p.prenom
    from public.task_claims c join public.profiles p on p.id = c.user_id
   where c.service_date = any (p_dates) and c.restaurant_id = public.current_resto()
     and (public.is_manager() or public.can_act_on_task_date(c.task_id, c.service_date));
$$;
create or replace function public.my_closures(p_since date) returns table (service_date date, team text, total integer, done integer, missed integer, declined integer, handed integer, abandoned integer, missed_tasks jsonb, closed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.service_date, c.team, c.total, c.done, c.missed, c.declined, c.handed, c.abandoned, c.missed_tasks, c.closed_at
    from public.service_closures c
   where auth.uid() is not null and c.user_id = auth.uid() and c.service_date >= p_since and c.restaurant_id = public.current_resto()
   order by c.service_date desc, c.team;
$$;

-- ------------------------------------------- 8) fonctions limitées au resto (étape 3) ---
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
    v_start := ((t.target_date::timestamp + make_interval(mins => case when t.target_team = 'jour' then 660 else coalesce(v_handover, 1110) end)) at time zone 'Europe/Paris');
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

create or replace function public.push_bilan_reminders(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_out jsonb;
begin
  perform public.push_assert(p_secret);
  with due as (
    select r.user_id, r.service_date, r.team from public.service_reports r
     where r.reminded_at is null and r.opened_at is null and r.sent_at <= now() - make_interval(mins => public.cfg(r.restaurant_id, 'bilan_reminder_min', 10))
       for update of r skip locked
  ), upd as (
    update public.service_reports r set reminded_at = now() from due
     where r.user_id = due.user_id and r.service_date = due.service_date and r.team = due.team
    returning r.user_id, r.service_date, r.team
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'service_date', u.service_date, 'team', u.team,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_out from upd u;
  return v_out;
end;
$$;

create or replace function public.test_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tu uuid; v_name text;
begin
  perform public.test_guard();
  v_tu := public.test_user_id();
  select prenom into v_name from public.profiles where id = v_tu;
  return jsonb_build_object(
    'server_now', now(),
    'planner', (select to_jsonb(p) - 'id' from public.planner_state p where id),
    'pending', jsonb_build_object(
      'outbox', (select count(*) from public.push_outbox where sent_at is null and not is_test and restaurant_id = public.current_resto()),
      'postponed_due', (select count(*) from public.task_occurrences o join public.tasks t on t.id = o.task_id where o.status = 'postponed' and o.postponed_until <= now() and not t.is_test and t.restaurant_id = public.current_resto()),
      'relances_due', (select count(*) from public.task_occurrences o join public.tasks t on t.id = o.task_id where o.status = 'sent' and not t.is_test and o.last_sent_at <= now() - interval '5 minutes' and t.restaurant_id = public.current_resto()),
      'transfers', (select count(*) from public.task_transfers where status = 'pending' and restaurant_id = public.current_resto())),
    'subs', jsonb_build_object('mine', (select count(*) from public.push_subscriptions where user_id = auth.uid()), 'test', (select count(*) from public.push_subscriptions where user_id = v_tu)),
    'test_user', case when v_tu is null then null else jsonb_build_object('id', v_tu, 'prenom', v_name) end,
    'test_tasks', (select count(*) from public.tasks where is_test and restaurant_id = public.current_resto()),
    'anomalies', (select count(*) from public.anomalies where restaurant_id = public.current_resto())
  );
end;
$$;

create or replace function public.test_set_account(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text;
begin
  perform public.test_guard();
  if p_email is null or btrim(p_email) = '' then
    if public.current_resto() = public.default_resto() then update public.test_config set test_user = null, updated_at = now() where id;
    else insert into public.restaurant_test_config (restaurant_id, test_user) values (public.current_resto(), null)
      on conflict (restaurant_id) do update set test_user = null, updated_at = now();
    end if;
    return jsonb_build_object('ok', true, 'test_user', null);
  end if;
  select id, prenom into v_id, v_name from public.profiles where lower(email) = lower(btrim(p_email)) and public.is_cashier(id) and id <> auth.uid();
  if v_id is null then raise exception 'aucun caissier avec cet email' using errcode = 'P0001'; end if;
  if public.current_resto() = public.default_resto() then update public.test_config set test_user = v_id, updated_at = now() where id;
  else insert into public.restaurant_test_config (restaurant_id, test_user) values (public.current_resto(), v_id)
    on conflict (restaurant_id) do update set test_user = excluded.test_user, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'test_user', jsonb_build_object('id', v_id, 'prenom', v_name));
end;
$$;

create or replace function public.test_sim_occurrence(p_task uuid, p_user uuid, p_date date, p_slot timestamptz default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test and restaurant_id = public.current_resto()) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  if p_user is distinct from auth.uid() and p_user is distinct from public.test_user_id() then raise exception 'utilisateur non autorisé pour un test' using errcode = '42501'; end if;
  return public.claim_occurrence(p_user, p_task, p_date, coalesce(p_slot, date_trunc('second', now())));
end;
$$;

create or replace function public.test_age(p_task uuid, p_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test and restaurant_id = public.current_resto()) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  update public.task_occurrences set
    last_sent_at = last_sent_at - make_interval(secs => p_seconds),
    first_sent_at = first_sent_at - make_interval(secs => p_seconds),
    postponed_until = postponed_until - make_interval(secs => p_seconds)
  where task_id = p_task;
  update public.task_transfers set expires_at = expires_at - make_interval(secs => p_seconds) where task_id = p_task;
end;
$$;

create or replace function public.test_inspect(p_task uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.test_guard();
  if not exists (select 1 from public.tasks where id = p_task and is_test and restaurant_id = public.current_resto()) then raise exception 'ce n''est pas une tâche de test' using errcode = '42501'; end if;
  return jsonb_build_object(
    'occurrences', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'status', status, 'reminders', reminders, 'reason', reason, 'postponed_until', postponed_until, 'service_date', service_date) order by first_sent_at), '[]'::jsonb) from public.task_occurrences where task_id = p_task),
    'outcomes', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'status', status, 'reason', reason, 'service_date', service_date)), '[]'::jsonb) from public.task_outcomes where task_id = p_task),
    'done', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'service_date', service_date)), '[]'::jsonb) from public.task_done where task_id = p_task),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'service_date', service_date)), '[]'::jsonb) from public.task_claims where task_id = p_task),
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('recipient_id', recipient_id, 'status', status)), '[]'::jsonb) from public.task_shares where task_id = p_task),
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to_user', to_user, 'status', status, 'whole_team', whole_team) order by created_at), '[]'::jsonb) from public.task_transfers where task_id = p_task),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'action', action, 'actor_id', actor_id, 'detail', detail, 'at', created_at) order by id), '[]'::jsonb) from public.task_events where task_id = p_task),
    'outbox', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'kind', kind, 'sent', sent_at is not null, 'is_test', is_test) order by id), '[]'::jsonb) from public.push_outbox where task_id = p_task)
  );
end;
$$;

create or replace function public.test_followups(p_delay_seconds integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.followups_run_resto(make_interval(secs => greatest(p_delay_seconds, 1)), public.cfg(public.current_resto(), 'relance_max', 6), true, public.current_resto());
end;
$$;

create or replace function public.test_notices() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return public.notices_run_resto(true, public.current_resto());
end;
$$;

create or replace function public.test_as(p_action text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  tu uuid := public.test_user_id();
  v_task uuid := nullif(p_args ->> 'task', '')::uuid;
  v_out jsonb;
begin
  perform public.test_guard();
  if tu is null then raise exception 'aucun compte de test désigné' using errcode = 'P0001'; end if;
  if p_action not in ('tasks', 'shared_with_me', 'transfers', 'respond_share', 'occ_act', 'transfer_respond', 'status') then
    raise exception 'action de test inconnue' using errcode = '22023';
  end if;
  -- toute action visant une tâche doit viser une tâche de TEST
  if v_task is not null and not exists (select 1 from public.tasks where id = v_task and is_test and restaurant_id = public.current_resto()) then
    raise exception 'ce n''est pas une tâche de test' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', tu::text, true);
  begin
    if p_action = 'tasks' then
      -- mêmes fonctions que la règle d'accès « tasks_select » (une fonction security definer ne passe pas par la RLS)
      v_out := (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'user_id', t.user_id)), '[]'::jsonb)
                  from public.tasks t
                 where t.restaurant_id = public.current_resto() and (t.user_id = tu or public.is_shared_with_me(t.id) or public.is_transferred_to_me(t.id))
                   and (not t.is_test or t.user_id = tu or tu = public.test_user_id()));
    elsif p_action = 'shared_with_me' then
      v_out := (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.shared_with_me() s);
    elsif p_action = 'transfers' then
      v_out := (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.transfers_overview(current_date - 3) x);
    elsif p_action = 'respond_share' then
      perform public.respond_share(v_task, (p_args ->> 'accept')::boolean);
      v_out := jsonb_build_object('ok', true);
    elsif p_action = 'occ_act' then
      v_out := public.occ_act(v_task, (p_args ->> 'date')::date, p_args ->> 'action', coalesce((p_args ->> 'minutes')::int, 10), p_args ->> 'reason');
    elsif p_action = 'transfer_respond' then
      v_out := public.transfer_respond((p_args ->> 'id')::uuid, (p_args ->> 'accept')::boolean);
    else
      v_out := public.my_status(v_task, (p_args ->> 'date')::date);
    end if;
  exception when others then
    perform set_config('request.jwt.claim.sub', me::text, true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', me::text, true);
  return coalesce(v_out, 'null'::jsonb);
end;
$$;

create or replace function public.test_cleanup() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_tasks integer; n_anom integer;
begin
  perform public.test_guard();
  delete from public.tasks where is_test and restaurant_id = public.current_resto();
  get diagnostics n_tasks = row_count;
  delete from public.anomalies where is_test and restaurant_id = public.current_resto();
  get diagnostics n_anom = row_count;
  return jsonb_build_object('tasks', n_tasks, 'anomalies', n_anom);
end;
$$;

create or replace function public.test_anomalies(p_limit integer default 100) returns table (id bigint, at timestamptz, prenom text, kind text, detail text, is_test boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.test_guard();
  return query select a.id, a.at, p.prenom, a.kind, a.detail, a.is_test from public.anomalies a left join public.profiles p on p.id = a.user_id where a.restaurant_id = public.current_resto() order by a.id desc limit least(greatest(p_limit, 1), 300);
end;
$$;

create or replace function public.test_clear_anomalies() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.test_guard();
  delete from public.anomalies where restaurant_id = public.current_resto();
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.test_scan() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_found jsonb := '[]'::jsonb; v_max integer := public.cfg(public.current_resto(), 'relance_max', 6); v_r uuid := public.current_resto();
begin
  perform public.test_guard();
  for r in
    select 'relance_sans_fin'::text as kind, o.user_id, format('« %s » : %s relances, toujours active', t.title, o.reminders) as detail
      from public.task_occurrences o join public.tasks t on t.id = o.task_id
     where o.status = 'sent' and o.reminders > v_max and not t.is_test and t.restaurant_id = v_r
    union all
    select 'relance_apres_action', o.user_id, format('« %s » : tâche faite ou refusée mais rappel encore actif depuis %s min', t.title, (extract(epoch from now() - o.last_sent_at) / 60)::int)
      from public.task_occurrences o join public.tasks t on t.id = o.task_id
     where o.status = 'sent' and not t.is_test and t.restaurant_id = v_r and o.last_sent_at < now() - interval '15 minutes'
       and (exists (select 1 from public.task_done d where d.task_id = o.task_id and d.user_id = o.user_id and d.service_date = o.service_date)
            or exists (select 1 from public.task_outcomes x where x.task_id = o.task_id and x.user_id = o.user_id and x.service_date = o.service_date))
    union all
    select 'transmission_sans_statut', x.user_id, format('« %s » : marquée transmise mais aucune transmission en cours', t.title)
      from public.task_outcomes x join public.tasks t on t.id = x.task_id
     where x.status = 'handed' and not t.is_test and t.restaurant_id = v_r
       and not exists (select 1 from public.task_transfers tr where tr.task_id = x.task_id and tr.from_user = x.user_id and tr.service_date = x.service_date and tr.status in ('pending', 'accepted'))
    union all
    select 'transmission_non_cloturee', tr.from_user, format('« %s » : transmission sans réponse depuis plus de 10 min après le délai', t.title)
      from public.task_transfers tr join public.tasks t on t.id = tr.task_id
     where tr.status = 'pending' and not t.is_test and t.restaurant_id = v_r and tr.expires_at < now() - interval '10 minutes'
    union all
    select 'notification_bloquee', b.user_id, format('« %s » : notification (%s) en attente depuis plus de 10 min', t.title, b.kind)
      from public.push_outbox b join public.tasks t on t.id = b.task_id
     where b.sent_at is null and not b.is_test and t.restaurant_id = v_r and b.created_at < now() - interval '10 minutes'
  loop
    if not exists (select 1 from public.anomalies a where a.kind = r.kind and a.detail = r.detail and a.at > now() - interval '1 hour' and a.restaurant_id = v_r) then
      insert into public.anomalies (kind, user_id, detail) values (r.kind, r.user_id, r.detail);
    end if;
    v_found := v_found || jsonb_build_object('kind', r.kind, 'detail', r.detail);
  end loop;
  return v_found;
end;
$$;

create or replace function public.followups_run_resto(p_delay interval, p_max integer, p_test boolean, p_resto uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_relances jsonb;
  v_postponed jsonb;
begin
  -- nettoyage : cochées, refusées / transmises / abandonnées, prises par un collègue, trop anciennes, plafond atteint
  update public.task_occurrences o set status = 'done', updated_at = now()
   where o.status in ('sent', 'seen', 'taken', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto)
     and exists (select 1 from public.task_done d where d.task_id = o.task_id and d.user_id = o.user_id and d.service_date = o.service_date);
  update public.task_occurrences o set status = 'dropped', reason = 'outcome', updated_at = now()
   where o.status in ('sent', 'seen', 'taken', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto)
     and exists (select 1 from public.task_outcomes x where x.task_id = o.task_id and x.user_id = o.user_id and x.service_date = o.service_date);
  update public.task_occurrences o set status = 'dropped', reason = 'taken_by_other', updated_at = now()
   where o.status in ('sent', 'seen', 'postponed')
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto)
     and exists (select 1 from public.task_claims c where c.task_id = o.task_id and c.service_date = o.service_date and c.user_id <> o.user_id);
  update public.task_occurrences o set status = 'dropped', reason = 'expired', updated_at = now()
   where o.status = 'sent' and o.last_sent_at < now() - interval '3 hours'
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto);
  update public.task_occurrences o set status = 'dropped', reason = 'max', updated_at = now()
   where o.status = 'sent'
     and o.reminders >= coalesce(p_max, public.cfg(o.restaurant_id, 'relance_max', 6))
     and o.last_sent_at <= now() - coalesce(p_delay, make_interval(mins => public.cfg(o.restaurant_id, 'relance_delay_min', 5)))
     and (select t.is_test from public.tasks t where t.id = o.task_id) = p_test
     and (p_resto is null or o.restaurant_id = p_resto);

  -- relances : seulement les rappels « envoyés » sans signe de vie. Une tâche « vue » ou « reportée » n'est JAMAIS relancée.
  with due as (
    select o.task_id, o.user_id, o.slot_at from public.task_occurrences o
      join public.tasks t on t.id = o.task_id
      join public.settings st on st.user_id = o.user_id
     where o.status = 'sent'
       and o.reminders < coalesce(p_max, public.cfg(o.restaurant_id, 'relance_max', 6))
       and o.last_sent_at <= now() - coalesce(p_delay, make_interval(mins => public.cfg(o.restaurant_id, 'relance_delay_min', 5)))
       and (p_resto is null or o.restaurant_id = p_resto)
       and t.is_test = p_test and not t.paused and st.notify
       and (p_test or exists (select 1 from public.push_subscriptions ps where ps.user_id = o.user_id))
       for update of o skip locked
  ), upd as (
    update public.task_occurrences o set reminders = o.reminders + 1, last_sent_at = now(), updated_at = now()
      from due where o.task_id = due.task_id and o.user_id = due.user_id and o.slot_at = due.slot_at
    returning o.task_id, o.user_id, o.service_date, o.reminders
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'task_id', u.task_id, 'service_date', u.service_date, 'n', u.reminders, 'title', t.title,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_relances from upd u join public.tasks t on t.id = u.task_id;

  -- tâches reportées arrivées à échéance (et tâches transmises dont l'équipe commence)
  with due as (
    select o.task_id, o.user_id, o.slot_at, o.reason as why from public.task_occurrences o
      join public.tasks t on t.id = o.task_id
      join public.settings st on st.user_id = o.user_id
     where o.status = 'postponed' and o.postponed_until <= now() and t.is_test = p_test and (p_resto is null or o.restaurant_id = p_resto) and not t.paused and st.notify
       and (p_test or exists (select 1 from public.push_subscriptions ps where ps.user_id = o.user_id))
       for update of o skip locked
  ), upd as (
    update public.task_occurrences o set status = 'sent', reminders = 0, last_sent_at = now(), postponed_until = null, updated_at = now()
      from due where o.task_id = due.task_id and o.user_id = due.user_id and o.slot_at = due.slot_at
    returning o.task_id, o.user_id, o.service_date, due.why as why
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'task_id', u.task_id, 'service_date', u.service_date, 'title', t.title, 'why', u.why,
           'who', (select p.prenom from public.task_transfers x join public.profiles p on p.id = x.from_user
                    where x.task_id = u.task_id and x.to_user = u.user_id and x.target_date = u.service_date and x.status = 'accepted' limit 1),
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id))), '[]'::jsonb)
    into v_postponed from upd u join public.tasks t on t.id = u.task_id;

  return jsonb_build_object('relances', v_relances, 'postponed', v_postponed);
end;
$$;

create or replace function public.followups_run(p_delay interval, p_max integer, p_test boolean) returns jsonb
language sql security definer set search_path = '' as $$
  select public.followups_run_resto(p_delay, p_max, p_test, null);
$$;

create or replace function public.push_followups(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  return public.followups_run_resto(null, null, false, null);   -- délai et plafond de CHAQUE resto
end;
$$;

create or replace function public.notices_run_resto(p_test boolean, p_resto uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_shares jsonb; v_claims jsonb; v_outbox jsonb;
begin
  perform public.transfer_sweep();

  with upd as (
    update public.task_shares s set notified_at = now()
     where s.notified_at is null and s.status = 'pending'
       and (select t.is_test from public.tasks t where t.id = s.task_id) = p_test
       and (p_resto is null or s.restaurant_id = p_resto)
    returning s.task_id, s.recipient_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.recipient_id, 'task_id', u.task_id, 'title', t.title, 'owner_prenom', p.prenom,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.recipient_id))), '[]'::jsonb)
    into v_shares from upd u join public.tasks t on t.id = u.task_id join public.profiles p on p.id = t.user_id;

  -- « Prénom s'en occupe » : prévient les AUTRES caissiers qui reçoivent la tâche ce jour-là (jamais le responsable)
  with upd as (
    update public.task_claims c set notified_at = now()
     where c.notified_at is null and (select t.is_test from public.tasks t where t.id = c.task_id) = p_test
       and (p_resto is null or c.restaurant_id = p_resto)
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
     where b.sent_at is null and b.is_test = p_test and (p_resto is null or b.restaurant_id = p_resto)
    returning b.id, b.user_id, b.kind, b.task_id, b.service_date, b.who, b.detail
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'user_id', u.user_id, 'kind', u.kind, 'task_id', u.task_id, 'service_date', u.service_date, 'title', t.title, 'who', u.who, 'detail', u.detail,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = u.user_id)) order by u.id), '[]'::jsonb)
    into v_outbox from upd u left join public.tasks t on t.id = u.task_id;

  return jsonb_build_object('shares', v_shares, 'claims', v_claims, 'outbox', v_outbox);
end;
$$;

create or replace function public.notices_run(p_test boolean) returns jsonb
language sql security definer set search_path = '' as $$
  select public.notices_run_resto(p_test, null);
$$;

create or replace function public.share_overview(p_task uuid, p_date date)
returns table (user_id uuid, prenom text, is_owner boolean, share_status text, progress text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() or not public.task_in_my_resto(p_task) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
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

create or replace function public.my_status(p_task uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.task_in_my_resto(p_task) or not (public.can_act_on_task_date(p_task, p_date) or public.sees_task(p_task) or public.owns_task(p_task) or public.is_shared_with_me(p_task) or public.is_transferred_to_me(p_task)) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  return public.occ_status(auth.uid(), p_task, p_date) - 'last_at';
end;
$$;

create or replace function public.task_history(p_task uuid, p_date date) returns table (prenom text, action text, detail text, created_at timestamptz, concerned text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.task_in_my_resto(p_task) or not (public.is_manager() or public.can_act_on_task_date(p_task, p_date) or public.is_shared_with_me(p_task) or public.is_transferred_to_me(p_task)) then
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

create or replace function public.service_overview(p_date date)
returns table (task_id uuid, title text, at_time text, team text, share_mode text, user_id uuid, prenom text, letter text, status text, reason text, handed_to text, postponed_until timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select t.id, t.title, t.at_time, t.team, t.share_mode, c.id, c.prenom, public.plan_letter(c.id, p_date),
           s.v ->> 'status', s.v ->> 'reason', s.v ->> 'handed_to', (s.v ->> 'postponed_until')::timestamptz, (s.v ->> 'last_at')::timestamptz
      from public.tasks t
      join public.profiles c on c.restaurant_id = public.current_resto() and public.is_worker(c.id)
      cross join lateral (select public.occ_status(c.id, t.id, p_date) as v) s
     where t.restaurant_id = public.current_resto() and not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
     order by t.at_time, t.title, c.prenom;
end;
$$;

create or replace function public.notify_planning_change(p_user uuid, p_actor uuid, p_date date, p_before text, p_after text) returns void
language plpgsql security definer set search_path = '' as $$
declare m uuid; v_name text; v_today date := public.current_service_date();
begin
  if p_before is not distinct from p_after then return; end if;
  if p_date < v_today or p_date > v_today + 1 then return; end if;
  if p_actor is null or p_actor <> p_user or not public.is_cashier(p_actor) then return; end if;   -- seulement quand le caissier lui-même agit
  select prenom into v_name from public.profiles where id = p_user;
  for m in select p.id from public.profiles p where p.restaurant_id = public.resto_of(p_user) and public.manager_wants_notice(p.id) loop
    insert into public.push_outbox (user_id, kind, task_id, service_date, who, detail)
      values (m, 'planning', null, p_date, v_name,
        (case when p_date = v_today then 'Aujourd''hui' else 'Demain' end) || ' (' || to_char(p_date, 'DD/MM') || ') : ' || public.team_label(p_before) || ' → ' || public.team_label(p_after));
  end loop;
end;
$$;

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
     where (p_user is null or l.user_id = p_user) and l.restaurant_id = public.current_resto()
     order by l.at desc, l.id desc limit least(greatest(p_limit, 1), 200);
end;
$$;

create or replace function public.team_planning(p_from date, p_days integer default 7)
returns table (user_id uuid, prenom text, service_date date, team text, is_exception boolean, week_filled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  return query
    select c.id, c.prenom, d::date, public.plan_letter(c.id, d::date),
           exists (select 1 from public.planning_days x where x.user_id = c.id and x.service_date = d::date and x.restaurant_id = c.restaurant_id),
           (select s.schedule is not null from public.settings s where s.user_id = c.id)
      from public.profiles c
      cross join generate_series(p_from, p_from + least(greatest(p_days, 1), 42) - 1, interval '1 day') d
     where c.restaurant_id = public.current_resto() and public.is_worker(c.id)
     order by c.prenom, d;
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
  v_timeout integer := public.cfg(public.current_resto(), 'transfer_timeout_min', 60);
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
    'restaurants', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'handover', r.releve_min)) from public.restaurants r where r.actif), '[]'::jsonb),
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

-- ------------------------------------------- 9) bilans et résumés de fin d'équipe, par resto ---
-- Tâches NON FAITES d'une équipe pour une journée, dans UN resto.
create or replace function public.missed_summary_resto(p_date date, p_team text, p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_handover integer := public.handover_of(p_resto); v_from integer; v_to integer; v_letter text := case p_team when 'jour' then 'J' else 'S' end; r record; v_lines jsonb := '[]'::jsonb; v_total integer := 0;
begin
  v_from := case p_team when 'jour' then 630 else v_handover end;
  v_to := case p_team when 'jour' then v_handover else 1559 end;
  for r in
    select c.prenom, count(*)::int as n
      from public.tasks t
      join public.profiles c on c.restaurant_id = p_resto and public.role_of(c.id) in ('caissier', 'responsable') and public.plan_letter(c.id, p_date) = v_letter
      cross join lateral (select public.occ_status(c.id, t.id, p_date) ->> 'status' as st) s
     where t.restaurant_id = p_resto and not t.archived and not t.is_test and public.receives_task(c.id, t.id, p_date)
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
-- (ancienne signature : le resto par défaut)
create or replace function public.missed_summary(p_date date, p_team text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.missed_summary_resto(p_date, p_team, (select id from public.restaurants where par_defaut limit 1));
$$;

-- Fin d'une équipe dans un resto (heure de ce resto) : Jour = relève, Soir = 2h du matin.
create or replace function public.team_end_at(p_resto uuid, p_date date, p_team text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select (p_date::timestamp + make_interval(mins => case when p_team = 'jour' then public.handover_of(p_resto) else 1560 end))
         at time zone coalesce((select fuseau from public.restaurants where id = p_resto), 'Europe/Paris');
$$;

-- Résumés de fin d'équipe pour les responsables : un par resto dont l'équipe vient de finir (dans les 15 min), une seule fois.
create or replace function public.push_manager_summaries(p_secret text, p_date date, p_team text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_sum jsonb; v_mgrs jsonb; v_out jsonb := '[]'::jsonb; v_end timestamptz;
begin
  perform public.push_assert(p_secret);
  for r in select id from public.restaurants where actif loop
    v_end := public.team_end_at(r.id, p_date, p_team);
    if now() < v_end or now() >= v_end + interval '15 minutes' then continue; end if;
    v_sum := public.missed_summary_resto(p_date, p_team, r.id);
    if (v_sum ->> 'total')::int = 0 then continue; end if;
    with ins as (
      insert into public.service_reports (user_id, service_date, team, remaining)
        select p.id, p_date, p_team, least((v_sum ->> 'total')::int, 32000) from public.profiles p
         where p.restaurant_id = r.id and public.role_of(p.id) = 'responsable' and public.manager_wants_notice(p.id)
      on conflict (user_id, service_date, team) do nothing returning user_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('user_id', i.user_id,
             'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = i.user_id))), '[]'::jsonb)
      into v_mgrs from ins i;
    if jsonb_array_length(v_mgrs) > 0 then v_out := v_out || jsonb_build_array(v_sum || jsonb_build_object('restaurant_id', r.id, 'managers', v_mgrs)); end if;
  end loop;
  return v_out;
end;
$$;
-- (ancienne signature, pour l'app pas encore mise à jour : le resto par défaut seulement)
create or replace function public.push_manager_summary(p_secret text, p_date date, p_team text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := (select id from public.restaurants where par_defaut limit 1); v_sum jsonb; v_mgrs jsonb;
begin
  perform public.push_assert(p_secret);
  v_sum := public.missed_summary_resto(p_date, p_team, v_resto);
  if (v_sum ->> 'total')::int = 0 then return jsonb_build_object('total', 0, 'lines', '[]'::jsonb, 'managers', '[]'::jsonb); end if;
  with ins as (
    insert into public.service_reports (user_id, service_date, team, remaining)
      select p.id, p_date, p_team, least((v_sum ->> 'total')::int, 32000) from public.profiles p
       where p.restaurant_id = v_resto and public.role_of(p.id) = 'responsable' and public.manager_wants_notice(p.id)
    on conflict (user_id, service_date, team) do nothing returning user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', i.user_id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth_key', ps.auth_key)), '[]'::jsonb) from public.push_subscriptions ps where ps.user_id = i.user_id))), '[]'::jsonb)
    into v_mgrs from ins i;
  return v_sum || jsonb_build_object('managers', v_mgrs);
end;
$$;

-- Bilan enregistré de chaque personne à la fin de SON équipe, avec les tâches de SON resto. p_resto : un seul resto
-- (le planificateur appelle resto par resto, à la fin de l'équipe de chacun) ; null = tous.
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
    v_from := case p_team when 'jour' then 630 else v_handover end;
    v_to := case p_team when 'jour' then v_handover else 1559 end;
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
         where t.restaurant_id = w.restaurant_id and not t.archived and not t.is_test and public.receives_task(w.id, t.id, p_date)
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
-- (ancienne signature : tous les restos)
create or replace function public.push_close_services(p_secret text, p_date date, p_team text) returns integer
language sql security definer set search_path = '' as $$
  select public.push_close_services_resto(p_secret, p_date, p_team, null);
$$;

-- -------------------------------------------- 10) règles d'accès : toujours DANS mon resto ---
drop policy if exists tasks_insert_own on public.tasks;
drop policy if exists tasks_insert_assigned on public.tasks;
drop policy if exists tasks_insert_manager on public.tasks;
create policy tasks_insert_manager on public.tasks for insert to authenticated
  with check (public.is_manager() and user_id = auth.uid() and assigned_by is null and restaurant_id = public.current_resto());
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto()) with check (public.is_manager() and restaurant_id = public.current_resto());
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto());
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (
    restaurant_id = public.current_resto()
    and (
      public.is_manager()
      or (
        (public.sees_task(id) or public.is_shared_with_me(id) or public.is_transferred_to_me(id))
        and not archived
        and (not is_test or user_id = auth.uid() or public.is_test_viewer())
      )
    )
  );

drop policy if exists task_done_own on public.task_done;
create policy task_done_own on public.task_done for all to authenticated
  using (user_id = auth.uid() and restaurant_id = public.current_resto())
  with check (user_id = auth.uid() and public.can_act_on_task_date(task_id, service_date));

drop policy if exists task_shares_select on public.task_shares;
create policy task_shares_select on public.task_shares for select to authenticated
  using (restaurant_id = public.current_resto() and (recipient_id = auth.uid() or public.owns_task(task_id)));
drop policy if exists task_shares_respond on public.task_shares;
create policy task_shares_respond on public.task_shares for update to authenticated
  using (recipient_id = auth.uid() and restaurant_id = public.current_resto()) with check (recipient_id = auth.uid());

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (public.is_manager() and restaurant_id = public.current_resto() and public.is_cashier(id)));

drop policy if exists planning_days_select on public.planning_days;
create policy planning_days_select on public.planning_days for select to authenticated
  using ((user_id = auth.uid() or public.is_manager()) and restaurant_id = public.current_resto());
drop policy if exists planning_days_insert on public.planning_days;
create policy planning_days_insert on public.planning_days for insert to authenticated
  with check (user_id = auth.uid() and service_date >= public.current_service_date() and not frozen and restaurant_id = public.current_resto());
drop policy if exists planning_days_update on public.planning_days;
create policy planning_days_update on public.planning_days for update to authenticated
  using (user_id = auth.uid() and service_date >= public.current_service_date() and restaurant_id = public.current_resto())
  with check (user_id = auth.uid() and service_date >= public.current_service_date() and not frozen);
drop policy if exists planning_days_delete on public.planning_days;
create policy planning_days_delete on public.planning_days for delete to authenticated
  using (user_id = auth.uid() and service_date >= public.current_service_date() and restaurant_id = public.current_resto());

drop policy if exists service_closures_select on public.service_closures;
create policy service_closures_select on public.service_closures for select to authenticated
  using ((user_id = auth.uid() or public.is_manager()) and restaurant_id = public.current_resto());

drop policy if exists missions_select on public.missions;
create policy missions_select on public.missions for select to authenticated
  using (
    restaurant_id = public.current_resto()
    and (
      public.is_manager()
      or (
        not is_test
        and case team
              when 'jour' then public.plan_has(auth.uid(), 'J')
              when 'soir' then public.plan_has(auth.uid(), 'S')
              else public.plan_has(auth.uid(), 'J') or public.plan_has(auth.uid(), 'S')
            end
      )
    )
  );
drop policy if exists missions_insert on public.missions;
create policy missions_insert on public.missions for insert to authenticated
  with check (public.is_manager() and user_id = auth.uid() and restaurant_id = public.current_resto());
drop policy if exists missions_update on public.missions;
create policy missions_update on public.missions for update to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto()) with check (public.is_manager() and restaurant_id = public.current_resto());
drop policy if exists missions_delete on public.missions;
create policy missions_delete on public.missions for delete to authenticated
  using (public.is_manager() and restaurant_id = public.current_resto());

-- ------------------------------------------------------------------------ 11) droits ---
revoke all on function public.resto_of(uuid), public.current_resto(), public.role_of(uuid), public.same_resto(uuid), public.task_resto(uuid),
  public.task_in_my_resto(uuid), public.is_platform_admin(), public.default_resto(), public.cfg(uuid, text, integer), public.handover_of(uuid), public.team_end_at(uuid, date, text) from public, anon;
grant execute on function public.resto_of(uuid), public.current_resto(), public.role_of(uuid), public.same_resto(uuid), public.task_resto(uuid),
  public.task_in_my_resto(uuid), public.is_platform_admin(), public.default_resto(), public.cfg(uuid, text, integer), public.handover_of(uuid), public.team_end_at(uuid, date, text) to authenticated;
revoke all on function public.followups_run_resto(interval, integer, boolean, uuid), public.notices_run_resto(boolean, uuid),
  public.missed_summary_resto(date, text, uuid), public.missed_summary(date, text) from public, anon, authenticated;
revoke all on function public.push_manager_summaries(text, date, text), public.push_close_services_resto(text, date, text, uuid) from public;
grant execute on function public.push_manager_summaries(text, date, text), public.push_close_services_resto(text, date, text, uuid) to anon, authenticated;
revoke all on function public.sync_profile_from_member(), public.sync_member_from_profile(), public.profile_resto_guard(), public.set_resto_current(),
  public.set_resto_from_task(), public.set_resto_from_user(), public.set_resto_outbox(), public.set_resto_anomaly(), public.set_resto_from_mission(),
  public.keep_resto() from public, anon, authenticated;

-- =============================================================================
--  ARRIVÉE DES EMPLOYÉS (étape 4) : codes d'invitation par resto, rôles et accès gérés depuis l'app
--  · le responsable crée un code (ou un lien) pour SON resto, avec le rôle donné (caissier / responsable)
--  · un nouveau compte qui saisit ce code rejoint ce resto ; un compte existant peut aussi rejoindre un autre resto
--  · le responsable change les rôles et retire / réintègre un membre depuis l'app : plus de SQL à la main
--  · « inscription libre » (par resto) : sans code, un nouveau compte rejoint le resto par défaut — activé pour #hb pour
--    ne rien changer aujourd'hui ; le responsable peut le couper dans l'app (recommandé une fois les codes distribués)
-- =============================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'restaurants' and column_name = 'inscription_libre') then
    alter table public.restaurants add column inscription_libre boolean not null default false;
    update public.restaurants set inscription_libre = true where par_defaut;   -- #hb : comme avant (à couper dans l'app)
  end if;
end $$;

create table if not exists public.invitations (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  code          text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  role          text not null default 'caissier' check (role in ('caissier', 'responsable')),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  max_uses      smallint not null default 1 check (max_uses between 1 and 50),
  uses          smallint not null default 0 check (uses >= 0),
  revoked       boolean not null default false
);
create index if not exists invitations_resto_idx on public.invitations (restaurant_id, created_at desc);
alter table public.invitations enable row level security;
revoke all on public.invitations from public, anon, authenticated;   -- uniquement par les fonctions ci-dessous

-- « hb4k-7qxm », « HB4K 7QXM » → « HB4K7QXM »
create or replace function public.normalize_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- 8 caractères sans ambiguïté (ni 0/O, ni 1/I/L) : environ 850 milliards de possibilités.
create or replace function public.new_invitation_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea; v_code text;
begin
  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex') || decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_abc, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.invitations where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- Un code est-il valable ? (écran d'inscription, sans compte) : seulement le nom du resto et le rôle, rien d'autre.
create or replace function public.invitation_check(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('ok', true, 'resto', r.nom, 'sigle', r.sigle, 'role', i.role)
       from public.invitations i join public.restaurants r on r.id = i.restaurant_id and r.actif
      where i.code = public.normalize_code(p_code) and not i.revoked and i.expires_at > now() and i.uses < i.max_uses),
    jsonb_build_object('ok', false));
$$;

-- Utilise un code pour une personne : elle devient membre du resto (avec le rôle du code) et ce resto devient son resto actif.
create or replace function public.consume_invitation(p_user uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i record; v_nom text;
begin
  select * into i from public.invitations where code = public.normalize_code(p_code) for update;
  if not found or i.revoked or i.expires_at <= now() or i.uses >= i.max_uses
     or not exists (select 1 from public.restaurants where id = i.restaurant_id and actif) then
    return jsonb_build_object('ok', false, 'reason', 'invalide');
  end if;
  select nom into v_nom from public.restaurants where id = i.restaurant_id;
  if exists (select 1 from public.membres where restaurant_id = i.restaurant_id and user_id = p_user and actif) then
    update public.profiles set restaurant_id = i.restaurant_id where id = p_user and restaurant_id is distinct from i.restaurant_id;
    return jsonb_build_object('ok', true, 'resto', v_nom, 'deja_membre', true);   -- le code n'est pas consommé
  end if;
  insert into public.membres (restaurant_id, user_id, role) values (i.restaurant_id, p_user, i.role)
    on conflict (restaurant_id, user_id) do update set actif = true, role = excluded.role;
  update public.invitations set uses = uses + 1 where id = i.id;
  update public.profiles set restaurant_id = i.restaurant_id where id = p_user and restaurant_id is distinct from i.restaurant_id;
  return jsonb_build_object('ok', true, 'resto', v_nom, 'role', i.role);
end;
$$;

-- Nouveau compte : avec un code valable, il rejoint ce resto ; sinon, le resto par défaut s'il accepte l'inscription libre ;
-- sinon aucun resto (l'app lui demandera un code).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_code text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'code', '')), ''); v_joined boolean := false; v_resto uuid;
begin
  insert into public.profiles (id, email, prenom)
  values (new.id, coalesce(new.email, ''), left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'prenom'), ''), 'Caissier'), 30));
  insert into public.settings (user_id) values (new.id);
  if v_code is not null then
    v_joined := coalesce((public.consume_invitation(new.id, v_code) ->> 'ok')::boolean, false);
  end if;
  if not v_joined then
    v_resto := (select id from public.restaurants where par_defaut and actif and inscription_libre limit 1);
    if v_resto is not null then
      insert into public.membres (restaurant_id, user_id, role) values (v_resto, new.id, 'caissier') on conflict do nothing;
    end if;
  end if;
  return new;
end;
$$;

-- Rejoindre un resto avec un code (compte déjà créé : nouvel employé sans resto, ou 2e resto).
create or replace function public.join_with_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non autorisé' using errcode = '42501'; end if;
  return public.consume_invitation(auth.uid(), p_code);
end;
$$;

-- Mes restos (membre actif) et lequel est actif ; changer de resto actif.
create or replace function public.my_restaurants() returns table (id uuid, nom text, sigle text, role text, courant boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.nom, r.sigle, m.role, r.id = (select restaurant_id from public.profiles where id = auth.uid())
    from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
   where m.user_id = auth.uid() and m.actif
   order by r.nom;
$$;
create or replace function public.switch_resto(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
                                        where m.user_id = auth.uid() and m.restaurant_id = p_resto and m.actif) then
    raise exception 'pas membre de ce resto' using errcode = '42501';
  end if;
  update public.profiles set restaurant_id = p_resto where id = auth.uid();
end;
$$;

-- ----------------------------------------------------------- le responsable, dans SON resto ---
create or replace function public.invitation_create(p_role text default 'caissier', p_days integer default 7, p_max_uses integer default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_id uuid; v_exp timestamptz;
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_role not in ('caissier', 'responsable') then raise exception 'rôle invalide' using errcode = '22023'; end if;
  if p_days is null or p_days not between 1 and 30 then raise exception 'durée invalide (1 à 30 jours)' using errcode = '22023'; end if;
  if p_max_uses is null or p_max_uses not between 1 and 50 then raise exception 'nombre d''utilisations invalide (1 à 50)' using errcode = '22023'; end if;
  if (select count(*) from public.invitations where restaurant_id = public.current_resto() and created_at > now() - interval '1 day') >= 50 then
    raise exception 'trop de codes aujourd''hui' using errcode = '22023';
  end if;
  v_code := public.new_invitation_code();
  v_exp := now() + make_interval(days => p_days);
  insert into public.invitations (restaurant_id, code, role, created_by, expires_at, max_uses)
    values (public.current_resto(), v_code, p_role, auth.uid(), v_exp, p_max_uses) returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', v_code, 'role', p_role, 'expires_at', v_exp, 'max_uses', p_max_uses);
end;
$$;

create or replace function public.invitation_list() returns table (id uuid, code text, role text, created_at timestamptz, expires_at timestamptz, max_uses smallint, uses smallint, revoked boolean, created_by text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.code, i.role, i.created_at, i.expires_at, i.max_uses, i.uses, i.revoked, p.prenom
    from public.invitations i left join public.profiles p on p.id = i.created_by
   where public.is_manager() and i.restaurant_id = public.current_resto() and i.created_at > now() - interval '60 days'
   order by i.created_at desc limit 50;
$$;

create or replace function public.invitation_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  update public.invitations set revoked = true where id = p_id and restaurant_id = public.current_resto();
  if not found then raise exception 'code introuvable' using errcode = '42501'; end if;
end;
$$;

create or replace function public.members_list() returns table (user_id uuid, prenom text, email text, role text, actif boolean, created_at timestamptz, moi boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.prenom, p.email, m.role, m.actif, m.created_at, m.user_id = auth.uid()
    from public.membres m join public.profiles p on p.id = m.user_id
   where public.is_manager() and m.restaurant_id = public.current_resto()
   order by m.actif desc, m.role desc, p.prenom;
$$;

-- Changer le rôle d'un membre de MON resto (jamais le mien : pas de risque de se retirer l'accès).
create or replace function public.member_set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'pas sur ton propre compte' using errcode = '22023'; end if;
  if p_role not in ('caissier', 'responsable') then raise exception 'rôle invalide' using errcode = '22023'; end if;
  update public.membres set role = p_role where restaurant_id = public.current_resto() and user_id = p_user;
  if not found then raise exception 'pas membre de ton resto' using errcode = '42501'; end if;
end;
$$;

-- Retirer / réintégrer un membre de MON resto (rien n'est supprimé : son historique reste).
create or replace function public.member_set_active(p_user uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'pas sur ton propre compte' using errcode = '22023'; end if;
  update public.membres set actif = coalesce(p_actif, false) where restaurant_id = public.current_resto() and user_id = p_user;
  if not found then raise exception 'pas membre de ton resto' using errcode = '42501'; end if;
  -- réintégré et sans resto actif : ce resto redevient le sien
  if p_actif then update public.profiles set restaurant_id = public.current_resto() where id = p_user and restaurant_id is null; end if;
end;
$$;

create or replace function public.resto_set_inscription_libre(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  update public.restaurants set inscription_libre = coalesce(p_on, false), updated_at = now() where id = public.current_resto();
end;
$$;

revoke all on function public.normalize_code(text), public.new_invitation_code(), public.consume_invitation(uuid, text) from public, anon, authenticated;
revoke all on function public.invitation_check(text) from public;
grant execute on function public.invitation_check(text) to anon, authenticated;
revoke all on function public.join_with_code(text), public.my_restaurants(), public.switch_resto(uuid), public.invitation_create(text, integer, integer),
  public.invitation_list(), public.invitation_revoke(uuid), public.members_list(), public.member_set_role(uuid, text), public.member_set_active(uuid, boolean),
  public.resto_set_inscription_libre(boolean) from public, anon;
grant execute on function public.join_with_code(text), public.my_restaurants(), public.switch_resto(uuid), public.invitation_create(text, integer, integer),
  public.invitation_list(), public.invitation_revoke(uuid), public.members_list(), public.member_set_role(uuid, text), public.member_set_active(uuid, boolean),
  public.resto_set_inscription_libre(boolean) to authenticated;

-- =============================================================================
--  MARQUE D'UN RESTO (étape 5) : nom, sigle, logo et couleurs lisibles sans compte (écran de démarrage, installation)
-- =============================================================================
create or replace function public.brand_public(p_slug text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs)
    from public.restaurants r
   where r.actif and ((p_slug is null and r.par_defaut) or (p_slug is not null and r.slug = lower(btrim(p_slug))))
   limit 1;
$$;
revoke all on function public.brand_public(text) from public;
grant execute on function public.brand_public(text) to anon, authenticated;

-- =============================================================================
--  HORAIRES D'UN RESTO (étape 6) : fuseau, ouverture, fin, premières tâches, relève et catégories lus depuis sa fiche
-- =============================================================================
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
    'restaurants', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'slug', r.slug, 'nom', r.nom, 'handover', r.releve_min, 'fuseau', r.fuseau, 'ouverture_min', r.ouverture_min, 'fin_service_min', r.fin_service_min, 'prep_min', r.prep_min)) from public.restaurants r where r.actif), '[]'::jsonb),
    'settings', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', st.user_id, 'notify', st.notify, 'schedule', st.schedule, 'handover_min', public.handover_of(pr.restaurant_id), 'bilan_lead_min', st.bilan_lead_min,
               'restaurant_id', pr.restaurant_id,
               'nb_restos', (select count(*) from public.membres mb where mb.user_id = st.user_id and mb.actif),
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

-- =============================================================================
--  ÉCRAN ADMIN (étape 8) : le responsable règle SON resto (identité, logo, couleur, horaires, règles, catégories) ;
--  l'administrateur de la plateforme crée les restos et peut régler n'importe lequel (sans jamais voir leurs données).
--  Tout passe par des fonctions qui vérifient le droit sur CE resto : la base refuse le reste.
-- =============================================================================

-- Qui peut régler ce resto : l'administrateur de la plateforme, ou un responsable actif de CE resto.
create or replace function public.can_manage_resto(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_resto is not null and (
    public.is_platform_admin()
    or exists (select 1 from public.membres m where m.restaurant_id = p_resto and m.user_id = auth.uid() and m.actif and m.role = 'responsable')
  );
$$;

create or replace function public.admin_assert(p_resto uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_resto(p_resto) then raise exception 'réservé au responsable de ce resto' using errcode = '42501'; end if;
end;
$$;

-- ------------------------------------------------------------------------------ lire la fiche complète ---
create or replace function public.resto_fiche(p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.admin_assert(p_resto);
  select * into r from public.restaurants where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  return jsonb_build_object(
    'id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs,
    'fuseau', r.fuseau, 'ouverture_min', r.ouverture_min, 'fin_service_min', r.fin_service_min, 'prep_min', r.prep_min, 'releve_min', r.releve_min,
    'categories', to_jsonb(r.categories), 'inscription_libre', r.inscription_libre, 'actif', r.actif, 'par_defaut', r.par_defaut,
    'rules', jsonb_build_object(
      'relance_delay_min', public.cfg(p_resto, 'relance_delay_min', 5),
      'relance_max', public.cfg(p_resto, 'relance_max', 6),
      'transfer_timeout_min', public.cfg(p_resto, 'transfer_timeout_min', 60),
      'bilan_reminder_min', public.cfg(p_resto, 'bilan_reminder_min', 10)),
    'nb_membres', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif),
    'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif and m.role = 'responsable'),
    'taches_par_categorie', coalesce((select jsonb_object_agg(c.category, c.n) from (select category, count(*) as n from public.tasks where restaurant_id = p_resto and not archived group by category) c), '{}'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------------- identité : nom, sigle, logo, couleur ---
create or replace function public.resto_update_identity(p_resto uuid, p_nom text, p_sigle text, p_logo_url text, p_couleur text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants; v_nom text := btrim(coalesce(p_nom, '')); v_sigle text := btrim(coalesce(p_sigle, '')); v_logo text := nullif(btrim(coalesce(p_logo_url, '')), ''); v_couleurs jsonb;
begin
  perform public.admin_assert(p_resto);
  if length(v_nom) not between 1 and 60 then raise exception 'nom : 1 à 60 caractères' using errcode = '22023'; end if;
  if length(v_sigle) not between 1 and 6 then raise exception 'sigle : 1 à 6 caractères' using errcode = '22023'; end if;
  -- le logo vient forcément du dossier de CE resto dans le stockage de l'app (jamais une adresse libre)
  if v_logo is not null and v_logo !~ ('^https://[^/]+/storage/v1/object/public/logos/' || p_resto::text || '/[A-Za-z0-9._-]{1,80}$') then
    raise exception 'logo invalide' using errcode = '22023';
  end if;
  if p_couleur is not null and p_couleur !~ '^#[0-9a-fA-F]{6}$' then raise exception 'couleur invalide (#rrggbb)' using errcode = '22023'; end if;
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  v_couleurs := r.couleurs;
  -- nouvelle couleur principale : les autres teintes se recalculent à partir d'elle
  if p_couleur is not null and lower(p_couleur) is distinct from lower(coalesce(r.couleurs ->> 'primary', '')) then
    v_couleurs := jsonb_build_object('primary', lower(p_couleur));
  end if;
  update public.restaurants set nom = v_nom, sigle = v_sigle, logo_url = v_logo, couleurs = v_couleurs, updated_at = now() where id = p_resto;
end;
$$;

-- ------------------------------------------------------------------------------------------ horaires ---
create or replace function public.resto_update_hours(p_resto uuid, p_fuseau text, p_ouverture integer, p_fin integer, p_prep integer, p_releve integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_assert(p_resto);
  if p_ouverture is null or p_fin is null or p_prep is null or p_releve is null
     or p_ouverture not between 0 and 1439 or p_fin not between 0 and 1439 or p_prep not between 0 and 1439 or p_releve not between 0 and 1439 then
    raise exception 'heure invalide' using errcode = '22023';
  end if;
  -- (la fiche elle-même refuse les horaires incohérents : service de moins d'1 h, relève hors service…)
  update public.restaurants set fuseau = coalesce(p_fuseau, fuseau), ouverture_min = p_ouverture, fin_service_min = p_fin, prep_min = p_prep, releve_min = p_releve, updated_at = now()
   where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
end;
$$;

-- ---------------------------------------------------------------------------- règles (seuils d'alerte) ---
create or replace function public.resto_set_rules(p_resto uuid, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v integer; lim integer[];
begin
  perform public.admin_assert(p_resto);
  if jsonb_typeof(coalesce(p_rules, 'null'::jsonb)) <> 'object' then raise exception 'règles invalides' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_rules) loop
    lim := case k when 'relance_delay_min' then array[1, 120] when 'relance_max' then array[0, 20]
                  when 'transfer_timeout_min' then array[5, 720] when 'bilan_reminder_min' then array[1, 120] end;
    if lim is null then raise exception 'règle inconnue : %', k using errcode = '22023'; end if;
    if jsonb_typeof(p_rules -> k) <> 'number' or (p_rules ->> k) !~ '^[0-9]{1,4}$' then raise exception 'valeur invalide pour %', k using errcode = '22023'; end if;
    v := (p_rules ->> k)::integer;
    if v not between lim[1] and lim[2] then raise exception '% : entre % et %', k, lim[1], lim[2] using errcode = '22023'; end if;
    insert into public.restaurant_config (restaurant_id, key, value) values (p_resto, k, v)
      on conflict (restaurant_id, key) do update set value = excluded.value;
  end loop;
end;
$$;

-- ------------------------------------------------------------------------------------------ catégories ---
-- p_renames : { "ancien nom": "nouveau nom" } — les tâches du resto suivent. Une catégorie encore utilisée ne peut pas être retirée.
create or replace function public.resto_set_categories(p_resto uuid, p_cats text[], p_renames jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants; v_old text[]; v_new text[]; c text; n integer; k text;
begin
  perform public.admin_assert(p_resto);
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  v_old := r.categories;
  -- la fiche nettoie la liste (vides, doublons, « Autre » en dernier) ; on la lit après coup
  update public.restaurants set categories = coalesce(p_cats, '{}'::text[]), updated_at = now() where id = p_resto returning categories into v_new;
  if jsonb_typeof(coalesce(p_renames, '{}'::jsonb)) = 'object' then
    for k in select jsonb_object_keys(p_renames) loop
      c := left(btrim(p_renames ->> k), 24);
      if c = any (v_new) and k = any (v_old) and k <> c then update public.tasks set category = c where restaurant_id = p_resto and category = k; end if;
    end loop;
  end if;
  foreach c in array v_old loop
    if c = any (v_new) then continue; end if;
    select count(*) into n from public.tasks where restaurant_id = p_resto and category = c and not archived;
    if n > 0 then raise exception '% tâche(s) utilisent encore « % » : change leur catégorie d''abord', n, c using errcode = '22023'; end if;
  end loop;
end;
$$;

-- --------------------------------------------------------------------- plateforme : liste et création ---
create or replace function public.admin_restos_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'couleurs', r.couleurs, 'actif', r.actif, 'par_defaut', r.par_defaut, 'created_at', r.created_at,
           'nb_membres', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif),
           'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = r.id and m.actif and m.role = 'responsable')) order by r.created_at) from public.restaurants r), '[]'::jsonb);
end;
$$;

create or replace function public.admin_invite_responsable(p_resto uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_exp timestamptz := now() + interval '30 days';
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  if not exists (select 1 from public.restaurants where id = p_resto) then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if (select count(*) from public.invitations where restaurant_id = p_resto and created_at > now() - interval '1 day') >= 50 then
    raise exception 'trop de codes aujourd''hui' using errcode = '22023';
  end if;
  v_code := public.new_invitation_code();
  insert into public.invitations (restaurant_id, code, role, created_by, expires_at, max_uses) values (p_resto, v_code, 'responsable', auth.uid(), v_exp, 1);
  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end;
$$;

create or replace function public.admin_resto_create(p_nom text, p_slug text, p_sigle text, p_couleur text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nom text := btrim(coalesce(p_nom, '')); v_slug text := lower(btrim(coalesce(p_slug, ''))); v_sigle text := btrim(coalesce(p_sigle, '')); v_id uuid; v_inv jsonb;
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  if length(v_nom) not between 1 and 60 then raise exception 'nom : 1 à 60 caractères' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,40}$' then raise exception 'adresse : 2 à 40 lettres minuscules, chiffres ou tirets' using errcode = '22023'; end if;
  if v_slug in ('admin', 'api') then raise exception 'adresse réservée' using errcode = '22023'; end if;
  if length(v_sigle) not between 1 and 6 then raise exception 'sigle : 1 à 6 caractères' using errcode = '22023'; end if;
  if p_couleur is not null and p_couleur !~ '^#[0-9a-fA-F]{6}$' then raise exception 'couleur invalide (#rrggbb)' using errcode = '22023'; end if;
  if exists (select 1 from public.restaurants where slug = v_slug) then raise exception 'adresse déjà prise' using errcode = '22023'; end if;
  insert into public.restaurants (slug, nom, sigle, couleurs, inscription_libre)
    values (v_slug, v_nom, v_sigle, case when p_couleur is null then '{}'::jsonb else jsonb_build_object('primary', lower(p_couleur)) end, false)
    returning id into v_id;
  v_inv := public.admin_invite_responsable(v_id);
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'code', v_inv ->> 'code', 'expires_at', v_inv ->> 'expires_at');
end;
$$;

revoke all on function public.can_manage_resto(uuid), public.admin_assert(uuid), public.resto_fiche(uuid), public.resto_update_identity(uuid, text, text, text, text),
  public.resto_update_hours(uuid, text, integer, integer, integer, integer), public.resto_set_rules(uuid, jsonb), public.resto_set_categories(uuid, text[], jsonb),
  public.admin_restos_list(), public.admin_invite_responsable(uuid), public.admin_resto_create(text, text, text, text) from public, anon;
grant execute on function public.can_manage_resto(uuid), public.resto_fiche(uuid), public.resto_update_identity(uuid, text, text, text, text),
  public.resto_update_hours(uuid, text, integer, integer, integer, integer), public.resto_set_rules(uuid, jsonb), public.resto_set_categories(uuid, text[], jsonb),
  public.admin_restos_list(), public.admin_invite_responsable(uuid), public.admin_resto_create(text, text, text, text) to authenticated;

-- ------------------------------------------------------------------------------- stockage des logos ---
-- Dossier public « logos », un sous-dossier par resto (« <id du resto>/logo-….png »). Images seulement, 1 Mo au plus ;
-- seuls les responsables de CE resto (et l'administrateur) peuvent y écrire. (Absent des bases de test : rien à faire alors.)
do $$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('logos', 'logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
      on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];
    execute 'drop policy if exists logos_manage_select on storage.objects';
    execute 'drop policy if exists logos_manage_insert on storage.objects';
    execute 'drop policy if exists logos_manage_update on storage.objects';
    execute 'drop policy if exists logos_manage_delete on storage.objects';
    execute $p$create policy logos_manage_select on storage.objects for select to authenticated
      using (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
    execute $p$create policy logos_manage_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
    execute $p$create policy logos_manage_update on storage.objects for update to authenticated
      using (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
    execute $p$create policy logos_manage_delete on storage.objects for delete to authenticated
      using (bucket_id = 'logos' and public.can_manage_resto(case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end))$p$;
  end if;
end $$;

-- =============================================================================
--  MODULE STOCK (étape 9, repris de « Commande Express ») : produits, fournisseurs, inventaire, commandes.
--  Chaque resto a SON stock : tout porte restaurant_id, rien n'est lisible d'un autre resto.
--  Le module est une option du resto (restaurants.stock_actif, réglée dans l'écran admin) : éteint, rien n'apparaît et la base refuse tout.
--  Qui peut quoi : le responsable gère produits, fournisseurs et commandes ; les caissiers font l'inventaire (compter le stock) et rien d'autre.
-- =============================================================================

-- ------------------------------------------------------------------- options du resto ---
alter table public.restaurants add column if not exists stock_actif boolean not null default false;
alter table public.restaurants add column if not exists zones_stock text[] not null default array['Frigo', 'Congélateur', 'Sec', 'Boissons', 'Emballages'];

create or replace function public.stock_on(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select stock_actif from public.restaurants where id = p_resto), false);
$$;

-- ------------------------------------------------------------------------------ tables ---
create table if not exists public.stock_fournisseurs (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  nom           text not null check (length(btrim(nom)) between 1 and 60),
  telephone     text check (telephone is null or length(telephone) <= 30),
  email         text check (email is null or length(email) <= 120),
  jours         text[] not null default '{}' check (jours <@ array['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']),
  archive       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create table if not exists public.stock_produits (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  nom            text not null check (length(btrim(nom)) between 1 and 80),
  zone           text not null check (length(btrim(zone)) between 1 and 24),
  unite          text not null default 'pièce' check (length(btrim(unite)) between 1 and 20),
  cond_taille    numeric not null default 1 check (cond_taille > 0 and cond_taille <= 100000),
  cond_libelle   text check (cond_libelle is null or length(cond_libelle) <= 40),
  fournisseur_id uuid references public.stock_fournisseurs (id) on delete set null,
  cible          numeric not null default 0 check (cible >= 0 and cible <= 1000000),
  stock          numeric not null default 0 check (stock >= 0 and stock <= 1000000),
  ordre          integer not null default 0,
  archive        boolean not null default false,
  compte_par     uuid references auth.users (id) on delete set null,
  compte_le      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create table if not exists public.stock_commandes (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  fournisseur_id  uuid references public.stock_fournisseurs (id) on delete set null,
  fournisseur_nom text not null,
  date_commande   date not null default current_date,
  livraison       date,
  statut          text not null default 'envoyee' check (statut in ('brouillon', 'envoyee', 'recue')),
  canal           text check (canal is null or canal in ('whatsapp', 'sms', 'email', 'copie')),
  message         text check (message is null or length(message) <= 4000),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create table if not exists public.stock_commande_lignes (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  commande_id   uuid not null references public.stock_commandes (id) on delete cascade,
  produit_id    uuid references public.stock_produits (id) on delete set null,
  produit_nom   text not null,
  cond_libelle  text,
  unite         text,
  qty           numeric not null check (qty > 0 and qty <= 100000)
);
create index if not exists stock_fournisseurs_resto_idx on public.stock_fournisseurs (restaurant_id);
create index if not exists stock_produits_resto_idx on public.stock_produits (restaurant_id, archive);
create index if not exists stock_commandes_resto_idx on public.stock_commandes (restaurant_id, date_commande desc);
create index if not exists stock_commande_lignes_cmd_idx on public.stock_commande_lignes (commande_id);

-- ------------------------------------------------------------ resto posé par la base ---
create or replace function public.set_resto_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.restaurant_id := coalesce(public.current_resto(), new.restaurant_id);
  return new;
end;
$$;
-- Un produit ne peut venir que d'un fournisseur DU MÊME resto.
create or replace function public.stock_check_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.fournisseur_id is not null and not exists (select 1 from public.stock_fournisseurs f where f.id = new.fournisseur_id and f.restaurant_id = new.restaurant_id) then
    raise exception 'fournisseur d''un autre resto' using errcode = '22023';
  end if;
  -- la zone doit exister dans la liste du resto (réglée dans l'écran admin)
  if new.archive is not true and not exists (select 1 from public.restaurants r where r.id = new.restaurant_id and new.zone = any (r.zones_stock)) then
    raise exception 'zone inconnue : %', new.zone using errcode = '22023';
  end if;
  return new;
end;
$$;
create or replace function public.stock_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['stock_fournisseurs', 'stock_produits', 'stock_commandes'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_resto', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.set_resto_stock()', t || '_set_resto', t);
    execute format('drop trigger if exists %I on public.%I', t || '_keep_resto', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.keep_resto()', t || '_keep_resto', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.stock_touch()', t || '_touch', t);
  end loop;
end $$;
drop trigger if exists stock_produits_zz_refs on public.stock_produits;
create trigger stock_produits_zz_refs before insert or update on public.stock_produits for each row execute function public.stock_check_refs();

-- ------------------------------------------------------------------ règles d'accès (RLS) ---
alter table public.stock_fournisseurs   enable row level security;
alter table public.stock_produits       enable row level security;
alter table public.stock_commandes      enable row level security;
alter table public.stock_commande_lignes enable row level security;

-- Lecture : produits pour tous les membres du resto (inventaire) ; fournisseurs et commandes pour le responsable seulement.
drop policy if exists stock_produits_select on public.stock_produits;
create policy stock_produits_select on public.stock_produits for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id));
drop policy if exists stock_fournisseurs_select on public.stock_fournisseurs;
create policy stock_fournisseurs_select on public.stock_fournisseurs for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());
drop policy if exists stock_commandes_select on public.stock_commandes;
create policy stock_commandes_select on public.stock_commandes for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());
drop policy if exists stock_lignes_select on public.stock_commande_lignes;
create policy stock_lignes_select on public.stock_commande_lignes for select to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());

-- Écriture directe : responsable, dans son resto, module allumé (les commandes passent par des fonctions).
drop policy if exists stock_produits_write on public.stock_produits;
create policy stock_produits_write on public.stock_produits for all to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager())
  with check (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());
drop policy if exists stock_fournisseurs_write on public.stock_fournisseurs;
create policy stock_fournisseurs_write on public.stock_fournisseurs for all to authenticated
  using (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager())
  with check (restaurant_id = public.current_resto() and public.stock_on(restaurant_id) and public.is_manager());

revoke all on public.stock_fournisseurs, public.stock_produits, public.stock_commandes, public.stock_commande_lignes from public, anon, authenticated;
grant select, insert, update, delete on public.stock_fournisseurs to authenticated;
grant select, delete on public.stock_produits to authenticated;
-- (le compteur « compté par / le » ne s'écrit pas à la main : seule stock_compter le fait)
grant insert (nom, zone, unite, cond_taille, cond_libelle, fournisseur_id, cible, stock, ordre, archive) on public.stock_produits to authenticated;
grant update (nom, zone, unite, cond_taille, cond_libelle, fournisseur_id, cible, stock, ordre, archive) on public.stock_produits to authenticated;
grant select on public.stock_commandes, public.stock_commande_lignes to authenticated;

-- ------------------------------------------------------------------ l'inventaire (tous les membres) ---
-- Compter un produit : tout membre du resto (caissier compris) peut fixer le stock, rien d'autre.
create or replace function public.stock_compter(p_produit uuid, p_stock numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if auth.uid() is null or v_resto is null or not public.stock_on(v_resto) then raise exception 'stock indisponible' using errcode = '42501'; end if;
  if p_stock is null or p_stock < 0 or p_stock > 1000000 then raise exception 'quantité invalide' using errcode = '22023'; end if;
  update public.stock_produits set stock = round(p_stock, 2), compte_par = auth.uid(), compte_le = now()
   where id = p_produit and restaurant_id = v_resto and not archive;
  if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
end;
$$;

-- ----------------------------------------------------------------------------- commandes ---
-- Enregistre une commande (une par fournisseur) avec ses lignes, d'un seul coup. p_lignes : [{produit_id, qty}].
create or replace function public.stock_commande_enregistrer(p_fournisseur uuid, p_livraison date, p_canal text, p_message text, p_lignes jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto(); v_id uuid; v_nom text; l jsonb; p public.stock_produits; n integer := 0;
begin
  if v_resto is null or not public.is_manager() or not public.stock_on(v_resto) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_canal is null or p_canal not in ('whatsapp', 'sms', 'email', 'copie') then raise exception 'canal invalide' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lignes, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lignes) not between 1 and 200 then raise exception 'commande vide ou trop longue' using errcode = '22023'; end if;
  if p_fournisseur is null then v_nom := 'Sans fournisseur';
  else
    select nom into v_nom from public.stock_fournisseurs where id = p_fournisseur and restaurant_id = v_resto;
    if v_nom is null then raise exception 'fournisseur introuvable' using errcode = '42501'; end if;
  end if;
  insert into public.stock_commandes (restaurant_id, fournisseur_id, fournisseur_nom, livraison, statut, canal, message, created_by)
    values (v_resto, p_fournisseur, v_nom, p_livraison, 'envoyee', p_canal, left(p_message, 4000), auth.uid()) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lignes) loop
    if jsonb_typeof(l -> 'qty') <> 'number' or (l ->> 'qty')::numeric <= 0 or (l ->> 'qty')::numeric > 100000 then raise exception 'quantité invalide' using errcode = '22023'; end if;
    select * into p from public.stock_produits where id = (l ->> 'produit_id')::uuid and restaurant_id = v_resto;
    if not found then raise exception 'produit introuvable' using errcode = '42501'; end if;
    insert into public.stock_commande_lignes (restaurant_id, commande_id, produit_id, produit_nom, cond_libelle, unite, qty)
      values (v_resto, v_id, p.id, p.nom, p.cond_libelle, p.unite, round((l ->> 'qty')::numeric, 2));
    n := n + 1;
  end loop;
  return v_id;
end;
$$;

-- Statut d'une commande ; « reçue » peut ajouter les quantités au stock.
create or replace function public.stock_commande_statut(p_id uuid, p_statut text, p_ajouter boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto(); c public.stock_commandes;
begin
  if v_resto is null or not public.is_manager() or not public.stock_on(v_resto) then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if p_statut is null or p_statut not in ('brouillon', 'envoyee', 'recue') then raise exception 'statut invalide' using errcode = '22023'; end if;
  select * into c from public.stock_commandes where id = p_id and restaurant_id = v_resto for update;
  if not found then raise exception 'commande introuvable' using errcode = '42501'; end if;
  if p_statut = 'recue' and c.statut <> 'recue' and coalesce(p_ajouter, false) then
    update public.stock_produits s set stock = least(1000000, s.stock + l.qty)
      from public.stock_commande_lignes l where l.commande_id = c.id and s.id = l.produit_id and s.restaurant_id = v_resto;
  end if;
  update public.stock_commandes set statut = p_statut where id = p_id;
end;
$$;

-- --------------------------------------------------------------- option du resto (admin) ---
create or replace function public.resto_set_stock(p_resto uuid, p_actif boolean, p_zones text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare z text; v_zones text[] := '{}'; v_old text[]; n integer;
begin
  perform public.admin_assert(p_resto);
  select zones_stock into v_old from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  foreach z in array coalesce(p_zones, '{}'::text[]) loop
    z := btrim(z);
    if length(z) = 0 or exists (select 1 from unnest(v_zones) x where lower(x) = lower(z)) then continue; end if;
    if length(z) > 24 then raise exception 'zone trop longue (24 caractères)' using errcode = '22023'; end if;
    v_zones := v_zones || z;
  end loop;
  if coalesce(array_length(v_zones, 1), 0) not between 1 and 12 then raise exception 'entre 1 et 12 zones' using errcode = '22023'; end if;
  -- une zone retirée ne doit plus contenir de produit
  foreach z in array v_old loop
    if z = any (v_zones) then continue; end if;
    select count(*) into n from public.stock_produits where restaurant_id = p_resto and zone = z and not archive;
    if n > 0 then raise exception '% produit(s) sont encore dans « % » : déplace-les d''abord', n, z using errcode = '22023'; end if;
  end loop;
  update public.restaurants set stock_actif = coalesce(p_actif, false), zones_stock = v_zones, updated_at = now() where id = p_resto;
end;
$$;

-- La fiche complète (écran admin) donne aussi l'option stock.
create or replace function public.resto_fiche(p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.admin_assert(p_resto);
  select * into r from public.restaurants where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  return jsonb_build_object(
    'id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs,
    'fuseau', r.fuseau, 'ouverture_min', r.ouverture_min, 'fin_service_min', r.fin_service_min, 'prep_min', r.prep_min, 'releve_min', r.releve_min,
    'categories', to_jsonb(r.categories), 'inscription_libre', r.inscription_libre, 'actif', r.actif, 'par_defaut', r.par_defaut,
    'stock_actif', r.stock_actif, 'zones_stock', to_jsonb(r.zones_stock),
    'rules', jsonb_build_object(
      'relance_delay_min', public.cfg(p_resto, 'relance_delay_min', 5),
      'relance_max', public.cfg(p_resto, 'relance_max', 6),
      'transfer_timeout_min', public.cfg(p_resto, 'transfer_timeout_min', 60),
      'bilan_reminder_min', public.cfg(p_resto, 'bilan_reminder_min', 10)),
    'nb_membres', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif),
    'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif and m.role = 'responsable'),
    'taches_par_categorie', coalesce((select jsonb_object_agg(c.category, c.n) from (select category, count(*) as n from public.tasks where restaurant_id = p_resto and not archived group by category) c), '{}'::jsonb),
    'produits_par_zone', coalesce((select jsonb_object_agg(c.zone, c.n) from (select zone, count(*) as n from public.stock_produits where restaurant_id = p_resto and not archive group by zone) c), '{}'::jsonb)
  );
end;
$$;

-- Le module est-il allumé pour MON resto ? (lu par l'app pour afficher ou cacher le stock ; sans rien révéler d'autre)
create or replace function public.stock_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.stock_on(public.current_resto())
    then jsonb_build_object('actif', true, 'zones', (select to_jsonb(zones_stock) from public.restaurants where id = public.current_resto()))
    else jsonb_build_object('actif', false, 'zones', '[]'::jsonb) end;
$$;

revoke all on function public.stock_on(uuid), public.stock_compter(uuid, numeric), public.stock_commande_enregistrer(uuid, date, text, text, jsonb),
  public.stock_commande_statut(uuid, text, boolean), public.resto_set_stock(uuid, boolean, text[]), public.resto_fiche(uuid), public.stock_info() from public, anon;
grant execute on function public.stock_on(uuid), public.stock_compter(uuid, numeric), public.stock_commande_enregistrer(uuid, date, text, text, jsonb),
  public.stock_commande_statut(uuid, text, boolean), public.resto_set_stock(uuid, boolean, text[]), public.resto_fiche(uuid), public.stock_info() to authenticated;

-- =============================================================================
--  SUPER ADMIN (étape 11) : le « cerveau » de la plateforme, distinct de tout resto.
--
--  - Un compte TECHNIQUE (adresse interne, aucun mail), membre d'aucun resto, créé une seule fois par super_compte_initialiser().
--  - Entrée par un CODE d'accès : vérifié ici seulement (haché bcrypt), jamais écrit dans le code source, posé une seule fois
--    par super_code_initialiser(...), puis modifiable depuis le tableau de bord.
--  - La route serveur de l'app appelle super_entree() avec un secret serveur (coffre Supabase « super_gate_secret ») :
--    5 essais ratés depuis un appareil => blocage ; trop d'essais ratés au total => porte fermée pour tous. Tout est journalisé.
--  - Code bon : le mot de passe du compte technique est remplacé par une valeur aléatoire à usage unique, renvoyée au serveur
--    seul, qui ouvre la session. Personne ne connaît ce mot de passe.
--  - Les pouvoirs ne valent que pour une session ENREGISTRÉE et non expirée (super_sessions) : cookies gardés après la sortie
--    ou l'expiration = plus aucun pouvoir.
--  - Journal en ajout seul : personne ne peut le modifier ni l'effacer.
-- =============================================================================

-- ------------------------------------------------------------------------------ tables ---
create table if not exists public.super_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.super_config (
  id                 boolean primary key default true check (id),
  code_hash          text,
  code_longueur      integer,
  code_change_le     timestamptz,
  essais_max         integer not null default 5  check (essais_max between 3 and 20),
  blocage_min        integer not null default 15 check (blocage_min between 1 and 1440),
  global_max         integer not null default 10 check (global_max between 5 and 200),
  global_fenetre_min integer not null default 60 check (global_fenetre_min between 10 and 1440),
  session_heures     integer not null default 8  check (session_heures between 1 and 24)
);
insert into public.super_config (id) values (true) on conflict do nothing;

-- Essais d'entrée : l'adresse n'est jamais gardée en clair, seulement son empreinte (calculée par le serveur avec le secret).
create table if not exists public.super_essais (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  empreinte text not null,
  resultat  text not null check (resultat in ('ok', 'rate', 'bloque'))
);
create index if not exists super_essais_at_idx on public.super_essais (at desc);
create index if not exists super_essais_emp_idx on public.super_essais (empreinte, at desc);

-- Ticket à usage unique (2 min) qui relie l'entrée par code à la session ouverte juste après.
create table if not exists public.super_tickets (
  hash      text primary key,
  user_id   uuid not null references auth.users (id) on delete cascade,
  expire_le timestamptz not null,
  utilise   boolean not null default false
);

create table if not exists public.super_sessions (
  session_id         uuid primary key,
  user_id            uuid not null references auth.users (id) on delete cascade,
  ouverte_le         timestamptz not null default now(),
  expire_le          timestamptz not null,
  fermee_le          timestamptz,
  essais_rates_avant integer not null default 0
);

create table if not exists public.super_journal (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  acteur        uuid,
  action        text not null,
  restaurant_id uuid,
  details       jsonb not null default '{}'::jsonb
);
create index if not exists super_journal_at_idx on public.super_journal (at desc);

create or replace function public.super_journal_immuable() returns trigger
language plpgsql as $$
begin
  raise exception 'le journal ne se modifie pas' using errcode = '42501';
end;
$$;
drop trigger if exists super_journal_fige on public.super_journal;
create trigger super_journal_fige before update or delete on public.super_journal
  for each row execute function public.super_journal_immuable();
drop trigger if exists super_journal_fige_tout on public.super_journal;
create trigger super_journal_fige_tout before truncate on public.super_journal
  for each statement execute function public.super_journal_immuable();

alter table public.super_admins   enable row level security;
alter table public.super_config   enable row level security;
alter table public.super_essais   enable row level security;
alter table public.super_tickets  enable row level security;
alter table public.super_sessions enable row level security;
alter table public.super_journal  enable row level security;
revoke all on public.super_admins, public.super_config, public.super_essais, public.super_tickets, public.super_sessions, public.super_journal
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------- garde-fous ---
-- Un super admin n'est membre d'aucun resto (et un membre de resto ne peut pas devenir super admin).
create or replace function public.super_pas_membre() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.super_admins where user_id = new.user_id) then
    raise exception 'un super admin n''est membre d''aucun resto' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists membres_pas_super on public.membres;
create trigger membres_pas_super before insert or update of user_id on public.membres
  for each row execute function public.super_pas_membre();

create or replace function public.super_sans_resto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.membres where user_id = new.user_id) then
    raise exception 'ce compte est membre d''un resto' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists super_admins_sans_resto on public.super_admins;
create trigger super_admins_sans_resto before insert on public.super_admins
  for each row execute function public.super_sans_resto();

-- ------------------------------------------------------------------------------ outils ---
create or replace function public.super_log(p_action text, p_resto uuid default null, p_details jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.super_journal (acteur, action, restaurant_id, details) values (auth.uid(), p_action, p_resto, coalesce(p_details, '{}'::jsonb));
$$;

-- Identifiant de la session courante (fourni par Supabase dans le jeton), ou null.
create or replace function public.jwt_session_id() returns uuid
language sql stable set search_path = '' as $$
  select case when s ~ '^[0-9a-fA-F-]{36}$' then s::uuid end
    from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id' as s) x;
$$;

-- Le seul test de pouvoir : CE compte, avec une session enregistrée, ni fermée ni expirée.
create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.super_admins a join public.super_sessions s on s.user_id = a.user_id
     where a.user_id = auth.uid() and s.session_id = public.jwt_session_id() and s.fermee_le is null and s.expire_le > now()
  );
$$;

-- Ce compte est-il le compte technique du super admin (avec ou sans session valide) ? Sert à l'app : session expirée =>
-- retour à la connexion, jamais l'écran « tu n'es rattaché à aucun restaurant ».
create or replace function public.is_super_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.super_admins where user_id = auth.uid());
$$;

-- Les fonctions et écrans « plateforme » existants passent au super admin. L'ancienne table admins_plateforme reste lue
-- jusqu'à ce que l'entrée super admin soit testée en vrai ; elle sera alors vidée (voir docs/SUPER-ADMIN.md).
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_super_admin() or exists (select 1 from public.admins_plateforme where user_id = auth.uid());
$$;

-- --------------------------------------------------------------------------- l'entrée ---
create or replace function public.super_entree(p_secret text, p_code text, p_empreinte text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.super_config;
  v_uid uuid := (select user_id from public.super_admins order by created_at limit 1);
  v_n integer; v_jusqu timestamptz; v_pw text; v_ticket text; v_email text;
begin
  if p_secret is null or p_secret = '' or not exists (
    select 1 from vault.decrypted_secrets where name = 'super_gate_secret' and decrypted_secret = p_secret
  ) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{16,128}$' then raise exception 'empreinte invalide' using errcode = '22023'; end if;

  select * into c from public.super_config where id for update; -- un essai à la fois
  if c.code_hash is null or v_uid is null then return jsonb_build_object('ok', false, 'raison', 'indisponible'); end if;
  delete from public.super_essais where at < now() - interval '30 days';

  -- porte fermée pour tous : trop d'essais ratés dans la fenêtre
  select at + make_interval(mins => c.global_fenetre_min) into v_jusqu from public.super_essais
   where resultat = 'rate' and at > now() - make_interval(mins => c.global_fenetre_min)
   order by at desc offset c.global_max - 1 limit 1;
  if v_jusqu is not null then
    insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'bloque');
    return jsonb_build_object('ok', false, 'raison', 'bloque', 'jusqu_a', v_jusqu);
  end if;

  -- cet appareil : essais ratés depuis sa dernière réussite, dans la durée de blocage
  select count(*), max(at) + make_interval(mins => c.blocage_min) into v_n, v_jusqu from public.super_essais e
   where e.empreinte = p_empreinte and e.resultat = 'rate' and e.at > now() - make_interval(mins => c.blocage_min)
     and e.at > coalesce((select max(at) from public.super_essais o where o.empreinte = p_empreinte and o.resultat = 'ok'), '-infinity');
  if v_n >= c.essais_max then
    insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'bloque');
    return jsonb_build_object('ok', false, 'raison', 'bloque', 'jusqu_a', v_jusqu);
  end if;

  if p_code is null or length(p_code) not between 1 and 64 or extensions.crypt(p_code, c.code_hash) <> c.code_hash then
    insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'rate');
    insert into public.super_journal (action, details) values ('entree_ratee', jsonb_build_object('appareil', left(p_empreinte, 12), 'essai', v_n + 1));
    if v_n + 1 >= c.essais_max then
      insert into public.super_journal (action, details) values ('entree_bloquee', jsonb_build_object('appareil', left(p_empreinte, 12), 'minutes', c.blocage_min));
    end if;
    if (select count(*) from public.super_essais where resultat = 'rate' and at > now() - make_interval(mins => c.global_fenetre_min)) = c.global_max then
      insert into public.super_journal (action, details) values ('entree_fermee_pour_tous', jsonb_build_object('minutes', c.global_fenetre_min));
    end if;
    if v_n + 1 >= c.essais_max then
      return jsonb_build_object('ok', false, 'raison', 'bloque', 'jusqu_a', now() + make_interval(mins => c.blocage_min));
    end if;
    return jsonb_build_object('ok', false, 'raison', 'code', 'restants', c.essais_max - v_n - 1);
  end if;

  -- bon code : mot de passe à usage unique (jamais stocké en clair) + ticket de 2 min pour enregistrer la session
  v_pw := encode(extensions.gen_random_bytes(32), 'hex');
  v_ticket := encode(extensions.gen_random_bytes(32), 'hex');
  update auth.users set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')), updated_at = now() where id = v_uid
    returning email into v_email;
  delete from public.super_tickets where user_id = v_uid;
  insert into public.super_tickets (hash, user_id, expire_le) values (encode(extensions.digest(v_ticket, 'sha256'), 'hex'), v_uid, now() + interval '2 minutes');
  insert into public.super_essais (empreinte, resultat) values (p_empreinte, 'ok');
  insert into public.super_journal (acteur, action, details) values (v_uid, 'entree_reussie', jsonb_build_object('appareil', left(p_empreinte, 12)));
  return jsonb_build_object('ok', true, 'email', v_email, 'password', v_pw, 'ticket', v_ticket);
end;
$$;

-- Juste après l'entrée, la session ouverte par le serveur s'enregistre avec le ticket (une seule session à la fois).
create or replace function public.super_session_ouvrir(p_ticket text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_sid uuid := public.jwt_session_id(); v_h text; v_exp timestamptz; v_rates integer;
begin
  if v_uid is null or v_sid is null or not exists (select 1 from public.super_admins where user_id = v_uid) then
    raise exception 'non autorisé' using errcode = '42501';
  end if;
  v_h := encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex');
  update public.super_tickets set utilise = true where hash = v_h and user_id = v_uid and not utilise and expire_le > now();
  if not found then raise exception 'ticket invalide ou expiré' using errcode = '42501'; end if;
  v_exp := now() + make_interval(hours => (select session_heures from public.super_config where id));
  v_rates := (select count(*) from public.super_essais where resultat = 'rate'
               and at > coalesce((select max(ouverte_le) from public.super_sessions where user_id = v_uid), '-infinity'));
  update public.super_sessions set fermee_le = now() where user_id = v_uid and fermee_le is null;
  insert into public.super_sessions (session_id, user_id, expire_le, essais_rates_avant) values (v_sid, v_uid, v_exp, v_rates)
    on conflict (session_id) do update set expire_le = excluded.expire_le, fermee_le = null, essais_rates_avant = excluded.essais_rates_avant;
  perform public.super_log('session_ouverte', null, jsonb_build_object('expire_le', v_exp));
  return jsonb_build_object('expire_le', v_exp, 'essais_rates', v_rates);
end;
$$;

create or replace function public.super_sortie() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.super_admins where user_id = auth.uid()) then raise exception 'non autorisé' using errcode = '42501'; end if;
  update public.super_sessions set fermee_le = now() where user_id = auth.uid() and session_id = public.jwt_session_id() and fermee_le is null;
  if found then perform public.super_log('session_fermee'); end if;
end;
$$;

create or replace function public.super_assert() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'réservé au super admin' using errcode = '42501'; end if;
end;
$$;

-- Ce que le tableau de bord affiche en haut : fin de session, essais ratés depuis la dernière visite, code trop court.
create or replace function public.super_moi() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.super_sessions; c public.super_config;
begin
  perform public.super_assert();
  select * into s from public.super_sessions where session_id = public.jwt_session_id();
  select * into c from public.super_config where id;
  return jsonb_build_object('expire_le', s.expire_le, 'essais_rates', s.essais_rates_avant, 'code_court', coalesce(c.code_longueur, 0) < 6,
    'code_change_le', c.code_change_le, 'essais_max', c.essais_max, 'blocage_min', c.blocage_min, 'global_max', c.global_max,
    'global_fenetre_min', c.global_fenetre_min, 'session_heures', c.session_heures);
end;
$$;

create or replace function public.super_code_changer(p_ancien text, p_nouveau text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_hash text := (select code_hash from public.super_config where id);
begin
  perform public.super_assert();
  if p_ancien is null or extensions.crypt(p_ancien, v_hash) <> v_hash then raise exception 'ancien code incorrect' using errcode = '22023'; end if;
  if p_nouveau is null or length(p_nouveau) not between 4 and 64 then raise exception 'nouveau code : 4 à 64 caractères' using errcode = '22023'; end if;
  if p_nouveau <> btrim(p_nouveau) then raise exception 'pas d''espace au début ni à la fin' using errcode = '22023'; end if;
  if p_nouveau = p_ancien then raise exception 'choisis un code différent de l''ancien' using errcode = '22023'; end if;
  update public.super_config set code_hash = extensions.crypt(p_nouveau, extensions.gen_salt('bf', 10)), code_longueur = length(p_nouveau), code_change_le = now() where id;
  perform public.super_log('code_change', null, jsonb_build_object('longueur', length(p_nouveau)));
end;
$$;

create or replace function public.super_journal_lire(p_limite integer default 100, p_avant bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return coalesce((select jsonb_agg(to_jsonb(j) order by j.id desc) from (
    select id, at, action, restaurant_id, details from public.super_journal
     where p_avant is null or id < p_avant order by id desc limit least(greatest(coalesce(p_limite, 100), 1), 500)) j), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------- mise en service (base seulement, jamais depuis l'app) ---
-- Crée le compte technique une seule fois. Adresse interne aléatoire (aucun mail), mot de passe aléatoire inconnu de tous.
create or replace function public.super_compte_initialiser() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (select user_id from public.super_admins order by created_at limit 1); v_email text;
begin
  if v_id is not null then return v_id; end if;
  v_id := gen_random_uuid();
  v_email := 'super-' || encode(extensions.gen_random_bytes(6), 'hex') || '@admin.invalid';
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf')), now(),
          '{"provider": "email", "providers": ["email"]}'::jsonb, '{"prenom": "Super admin"}'::jsonb, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  delete from public.membres where user_id = v_id; -- l'inscription l'a peut-être rattaché au resto par défaut
  update public.profiles set restaurant_id = null where id = v_id;
  insert into public.super_admins (user_id) values (v_id);
  insert into public.super_journal (acteur, action) values (v_id, 'compte_cree');
  return v_id;
end;
$$;

-- Pose le code d'accès initial, une seule fois (refuse s'il existe déjà : ensuite, on le change depuis le tableau de bord).
create or replace function public.super_code_initialiser(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select code_hash from public.super_config where id) is not null then raise exception 'code déjà posé' using errcode = '42501'; end if;
  if p_code is null or length(p_code) not between 4 and 64 then raise exception 'code : 4 à 64 caractères' using errcode = '22023'; end if;
  update public.super_config set code_hash = extensions.crypt(p_code, extensions.gen_salt('bf', 10)), code_longueur = length(p_code), code_change_le = now() where id;
  insert into public.super_journal (action, details) values ('code_initialise', jsonb_build_object('longueur', length(p_code)));
end;
$$;

-- ------------------------------------------------------------------------------ droits ---
revoke all on function public.super_journal_immuable(), public.super_pas_membre(), public.super_sans_resto(), public.super_log(text, uuid, jsonb),
  public.jwt_session_id(), public.is_super_admin(), public.is_super_account(), public.is_platform_admin(), public.super_entree(text, text, text), public.super_session_ouvrir(text),
  public.super_sortie(), public.super_assert(), public.super_moi(), public.super_code_changer(text, text), public.super_journal_lire(integer, bigint),
  public.super_compte_initialiser(), public.super_code_initialiser(text) from public, anon, authenticated;
grant execute on function public.super_entree(text, text, text) to anon, authenticated;
grant execute on function public.is_super_admin(), public.is_super_account(), public.is_platform_admin(), public.jwt_session_id(), public.super_session_ouvrir(text), public.super_sortie(),
  public.super_moi(), public.super_code_changer(text, text), public.super_journal_lire(integer, bigint) to authenticated;

-- =============================================================================
--  SUPER ADMIN, ÉTAPE 13 : gérer les restos (créer, suspendre, supprimer vers la corbeille, restaurer, purger)
--  - un resto suspendu ou à la corbeille est « éteint » : ses membres ne voient plus rien et ne reçoivent plus de rappels ;
--  - #hb n'est pas un resto « à part » pour le super admin : même suspension, même corbeille, même purge que les autres ;
--  - rien n'est détruit sans passer par la corbeille, puis une purge où l'on recopie le nom du resto ;
--  - chaque action est au journal du super admin ; toute écriture du super admin dans un resto aussi (colonnes seulement, jamais les valeurs).
--  Rejouable sans danger.
-- =============================================================================

-- ------------------------------------------------------------------------------ état d'un resto ---
alter table public.restaurants add column if not exists suspendu_le timestamptz;
alter table public.restaurants add column if not exists supprime_le timestamptz;

-- Un resto supprimé ou suspendu est toujours inactif (#hb comme les autres : le super admin n'a aucun resto « à part »).
create or replace function public.restaurants_etat() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.supprime_le is not null then new.actif := false; end if;
  if new.suspendu_le is not null then new.actif := false; end if;
  return new;
end;
$$;
drop trigger if exists restaurants_etat on public.restaurants;
create trigger restaurants_etat before insert or update on public.restaurants
  for each row execute function public.restaurants_etat();

-- (plus de protection particulière pour #hb : les restos sont tous traités pareil par le super admin)
drop trigger if exists restaurants_pas_hb on public.restaurants;
drop function if exists public.restaurants_pas_hb();

-- ------------------------------------------- un resto éteint ne donne plus aucun accès à ses membres ---
create or replace function public.resto_of(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.restaurant_id from public.profiles p
   where p.id = p_user
     and exists (select 1 from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
                  where m.user_id = p.id and m.restaurant_id = p.restaurant_id and m.actif);
$$;
create or replace function public.role_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.membres m
    join public.profiles p on p.id = m.user_id and p.restaurant_id = m.restaurant_id
    join public.restaurants r on r.id = m.restaurant_id and r.actif
   where m.user_id = p_user and m.actif;
$$;
create or replace function public.can_manage_resto(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_resto is not null and (
    public.is_platform_admin()
    or exists (select 1 from public.membres m join public.restaurants r on r.id = m.restaurant_id and r.actif
                where m.restaurant_id = p_resto and m.user_id = auth.uid() and m.actif and m.role = 'responsable')
  );
$$;

-- Ce que voit un membre dont le resto est éteint : « ton resto est suspendu » plutôt qu'un écran vide.
create or replace function public.resto_statut() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('statut', case when r.supprime_le is not null then 'supprime' when r.actif then 'ok' else 'suspendu' end, 'nom', r.nom)
      from public.profiles p
      join public.membres m on m.user_id = p.id and m.restaurant_id = p.restaurant_id and m.actif
      join public.restaurants r on r.id = p.restaurant_id
     where p.id = auth.uid()
  ), jsonb_build_object('statut', 'aucun'));
$$;

-- ----------------------------------------------------------- trace des écritures du super admin ---
-- Toute écriture faite par le super admin dans un resto, ses réglages, ses codes d'invitation ou son équipe est journalisée
-- (table, opération, colonnes touchées : jamais les valeurs). Les fonctions super_* se journalisent elles-mêmes (hb.sans_audit).
create or replace function public.super_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_resto uuid; v_cols text[];
begin
  if coalesce(current_setting('hb.sans_audit', true), '') = '1' or not public.is_super_admin() then return null; end if;
  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_resto := case when tg_table_name = 'restaurants' then (coalesce(v_new, v_old) ->> 'id')::uuid else (coalesce(v_new, v_old) ->> 'restaurant_id')::uuid end;
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_cols from jsonb_object_keys(v_new) k
     where k <> 'updated_at' and (v_old -> k) is distinct from (v_new -> k);
    if v_cols is null then return null; end if;
  end if;
  insert into public.super_journal (acteur, action, restaurant_id, details)
  values (auth.uid(), 'ecriture', v_resto, jsonb_build_object('table', tg_table_name, 'operation', lower(tg_op), 'colonnes', to_jsonb(v_cols)));
  return null;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['restaurants', 'restaurant_config', 'invitations', 'membres'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_super_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.super_audit()', t || '_super_audit', t);
  end loop;
end $$;

-- Le planificateur ne lit plus les missions d'un resto suspendu ou à la corbeille : plus aucun rappel.
create or replace function public.push_missions(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_assert(p_secret);
  delete from public.mission_sends where sent_at < now() - interval '4 days';
  return coalesce((select jsonb_agg(to_jsonb(m)) from public.missions m
                    where not m.paused and not m.is_test and exists (select 1 from public.restaurants r where r.id = m.restaurant_id and r.actif)), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------- adresses réservées (+ « super ») ---
create or replace function public.admin_resto_create(p_nom text, p_slug text, p_sigle text, p_couleur text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nom text := btrim(coalesce(p_nom, '')); v_slug text := lower(btrim(coalesce(p_slug, ''))); v_sigle text := btrim(coalesce(p_sigle, '')); v_id uuid; v_inv jsonb;
begin
  if not public.is_platform_admin() then raise exception 'réservé à l''administrateur' using errcode = '42501'; end if;
  if length(v_nom) not between 1 and 60 then raise exception 'nom : 1 à 60 caractères' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,40}$' then raise exception 'adresse : 2 à 40 lettres minuscules, chiffres ou tirets' using errcode = '22023'; end if;
  if v_slug in ('admin', 'api', 'super') then raise exception 'adresse réservée' using errcode = '22023'; end if;
  if length(v_sigle) not between 1 and 6 then raise exception 'sigle : 1 à 6 caractères' using errcode = '22023'; end if;
  if p_couleur is not null and p_couleur !~ '^#[0-9a-fA-F]{6}$' then raise exception 'couleur invalide (#rrggbb)' using errcode = '22023'; end if;
  if exists (select 1 from public.restaurants where slug = v_slug) then raise exception 'adresse déjà prise' using errcode = '22023'; end if;
  insert into public.restaurants (slug, nom, sigle, couleurs, inscription_libre)
    values (v_slug, v_nom, v_sigle, case when p_couleur is null then '{}'::jsonb else jsonb_build_object('primary', lower(p_couleur)) end, false)
    returning id into v_id;
  v_inv := public.admin_invite_responsable(v_id);
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'code', v_inv ->> 'code', 'expires_at', v_inv ->> 'expires_at');
end;
$$;

-- ----------------------------------------------------------------------- les actions du super admin ---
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

create or replace function public.super_resto_creer(p_nom text, p_slug text, p_sigle text, p_couleur text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.super_assert();
  perform set_config('hb.sans_audit', '1', true);
  v := public.admin_resto_create(p_nom, p_slug, p_sigle, p_couleur);
  perform public.super_log('resto_cree', (v ->> 'id')::uuid, jsonb_build_object('slug', v ->> 'slug', 'nom', btrim(p_nom)));
  perform set_config('hb.sans_audit', '', true);
  return v;
end;
$$;

create or replace function public.super_resto_suspendre(p_resto uuid, p_suspendre boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.supprime_le is not null then raise exception 'ce resto est à la corbeille : restaure-le d''abord' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  if p_suspendre then
    update public.restaurants set suspendu_le = coalesce(suspendu_le, now()), actif = false where id = p_resto;
  else
    update public.restaurants set suspendu_le = null, actif = true where id = p_resto;
  end if;
  perform public.super_log(case when p_suspendre then 'resto_suspendu' else 'resto_reactive' end, p_resto, jsonb_build_object('nom', r.nom));
  perform set_config('hb.sans_audit', '', true);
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

create or replace function public.super_resto_restaurer(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.super_assert();
  select * into r from public.restaurants where id = p_resto for update;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  if r.supprime_le is null then raise exception 'ce resto n''est pas à la corbeille' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  update public.restaurants set supprime_le = null, suspendu_le = null, actif = true where id = p_resto;
  perform public.super_log('resto_restaure', p_resto, jsonb_build_object('nom', r.nom));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

-- Purge définitive : seulement depuis la corbeille, en recopiant le nom exact. Les comptes des personnes restent (ils n'ont plus de resto).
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

-- ------------------------------------------------------------------------------ droits ---
revoke all on function public.restaurants_etat(), public.super_audit(), public.resto_statut(),
  public.super_restos_list(), public.super_resto_creer(text, text, text, text), public.super_resto_suspendre(uuid, boolean),
  public.super_resto_supprimer(uuid), public.super_resto_restaurer(uuid), public.super_resto_purger(uuid, text) from public, anon, authenticated;
grant execute on function public.resto_statut(), public.super_restos_list(), public.super_resto_creer(text, text, text, text),
  public.super_resto_suspendre(uuid, boolean), public.super_resto_supprimer(uuid), public.super_resto_restaurer(uuid),
  public.super_resto_purger(uuid, text) to authenticated;

-- =============================================================================
--  SUPER ADMIN : comptes, rôles et statistiques
--  - liste de TOUS les comptes (jamais de mot de passe ni de jeton) avec leurs restos et rôles ;
--  - changer un rôle, retirer / réintégrer quelqu'un d'un resto, suspendre / réactiver un compte ;
--  - chiffres de la plateforme et de chaque resto (des nombres seulement : aucune donnée interne d'un resto) ;
--  - chaque action est au journal du super admin ; le compte technique du super admin n'est jamais modifiable.
--  Rejouable sans danger.
-- =============================================================================

-- Un compte à toucher : il doit exister, et ne pas être le compte technique du super admin.
create or replace function public.super_compte_cible(p_user uuid) returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if exists (select 1 from public.super_admins where user_id = p_user) then
    raise exception 'ce compte n''est pas modifiable' using errcode = '42501';
  end if;
  select * into p from public.profiles where id = p_user;
  if not found then raise exception 'compte introuvable' using errcode = '22023'; end if;
  return p;
end;
$$;

create or replace function public.super_comptes_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'prenom', p.prenom, 'email', p.email, 'created_at', p.created_at,
      'derniere_connexion', u.last_sign_in_at,
      'suspendu', coalesce(u.banned_until > now(), false),
      'restos', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nom', r.nom, 'role', m.role, 'actif', m.actif, 'resto_actif', r.actif and r.supprime_le is null) order by r.nom)
                            from public.membres m join public.restaurants r on r.id = m.restaurant_id where m.user_id = p.id), '[]'::jsonb)
    ) order by lower(p.prenom), p.created_at)
      from public.profiles p join auth.users u on u.id = p.id
     where not exists (select 1 from public.super_admins a where a.user_id = p.id)
  ), '[]'::jsonb);
end;
$$;

-- Changer le rôle de quelqu'un dans un resto (le resto n'est pas obligé d'avoir un responsable : le super admin peut en inviter un autre).
create or replace function public.super_compte_role(p_user uuid, p_resto uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.profiles; r public.restaurants;
begin
  perform public.super_assert();
  c := public.super_compte_cible(p_user);
  if p_role not in ('caissier', 'responsable') then raise exception 'rôle invalide' using errcode = '22023'; end if;
  select * into r from public.restaurants where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  update public.membres set role = p_role where restaurant_id = p_resto and user_id = p_user;
  if not found then
    perform set_config('hb.sans_audit', '', true);
    raise exception 'cette personne n''est pas membre de ce resto' using errcode = '22023';
  end if;
  perform public.super_log('compte_role', p_resto, jsonb_build_object('prenom', c.prenom, 'resto', r.nom, 'role', p_role));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

-- Retirer quelqu'un d'un resto, ou le réintégrer. Rien n'est supprimé : son historique reste.
create or replace function public.super_compte_membre(p_user uuid, p_resto uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.profiles; r public.restaurants; v_autre uuid;
begin
  perform public.super_assert();
  c := public.super_compte_cible(p_user);
  select * into r from public.restaurants where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '22023'; end if;
  perform set_config('hb.sans_audit', '1', true);
  update public.membres set actif = coalesce(p_actif, false) where restaurant_id = p_resto and user_id = p_user;
  if not found then
    perform set_config('hb.sans_audit', '', true);
    raise exception 'cette personne n''est pas membre de ce resto' using errcode = '22023';
  end if;
  if p_actif then
    update public.profiles set restaurant_id = p_resto where id = p_user and restaurant_id is null;
  elsif c.restaurant_id = p_resto then
    select m.restaurant_id into v_autre from public.membres m where m.user_id = p_user and m.actif and m.restaurant_id <> p_resto order by m.created_at limit 1;
    update public.profiles set restaurant_id = v_autre where id = p_user;
  end if;
  perform public.super_log(case when p_actif then 'compte_reintegre' else 'compte_retire' end, p_resto, jsonb_build_object('prenom', c.prenom, 'resto', r.nom));
  perform set_config('hb.sans_audit', '', true);
end;
$$;

-- Suspendre un compte : plus de connexion (ni de renouvellement de session), plus de rappels sur ses appareils. Rien n'est effacé.
create or replace function public.super_compte_suspendre(p_user uuid, p_suspendre boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.profiles;
begin
  perform public.super_assert();
  c := public.super_compte_cible(p_user);
  update auth.users set banned_until = case when p_suspendre then now() + interval '100 years' else null end where id = p_user;
  if p_suspendre then
    delete from public.push_subscriptions where user_id = p_user;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
  end if;
  perform public.super_log(case when p_suspendre then 'compte_suspendu' else 'compte_reactive' end, null, jsonb_build_object('prenom', c.prenom));
end;
$$;

-- Trace d'une action faite ailleurs (envoi d'un lien de réinitialisation par la messagerie de Supabase) : liste blanche.
create or replace function public.super_compte_trace(p_user uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.profiles;
begin
  perform public.super_assert();
  c := public.super_compte_cible(p_user);
  if p_action <> 'compte_lien_envoye' then raise exception 'action inconnue' using errcode = '22023'; end if;
  perform public.super_log(p_action, null, jsonb_build_object('prenom', c.prenom));
end;
$$;

-- Chiffres de la plateforme (des nombres seulement).
create or replace function public.super_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return jsonb_build_object(
    'comptes', (select count(*) from public.profiles p where not exists (select 1 from public.super_admins a where a.user_id = p.id)),
    'sans_resto', (select count(*) from public.profiles p where not exists (select 1 from public.super_admins a where a.user_id = p.id)
                      and not exists (select 1 from public.membres m where m.user_id = p.id and m.actif)),
    'suspendus', (select count(*) from auth.users u where u.banned_until > now()),
    'actifs_7j', (select count(*) from public.profiles p join auth.users u on u.id = p.id
                    where u.last_sign_in_at > now() - interval '7 days' and not exists (select 1 from public.super_admins a where a.user_id = p.id)),
    'coches_7j', (select count(*) from public.task_done d where d.done_at > now() - interval '7 days'),
    'coches_30j', (select count(*) from public.task_done d where d.done_at > now() - interval '30 days'));
end;
$$;

-- Chiffres par resto : membres connectés sur 7 jours, cases cochées sur 7 et 30 jours, dernière activité.
create or replace function public.super_restos_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.super_assert();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id,
      'actifs_7j', (select count(*) from public.membres m join auth.users u on u.id = m.user_id where m.restaurant_id = r.id and m.actif and u.last_sign_in_at > now() - interval '7 days'),
      'coches_7j', (select count(*) from public.task_done d join public.tasks t on t.id = d.task_id where t.restaurant_id = r.id and d.done_at > now() - interval '7 days'),
      'coches_30j', (select count(*) from public.task_done d join public.tasks t on t.id = d.task_id where t.restaurant_id = r.id and d.done_at > now() - interval '30 days'),
      'derniere_activite', (select max(d.done_at) from public.task_done d join public.tasks t on t.id = d.task_id where t.restaurant_id = r.id)))
    from public.restaurants r), '[]'::jsonb);
end;
$$;

revoke all on function public.super_compte_cible(uuid), public.super_comptes_list(), public.super_compte_role(uuid, uuid, text),
  public.super_compte_membre(uuid, uuid, boolean), public.super_compte_suspendre(uuid, boolean), public.super_compte_trace(uuid, text),
  public.super_stats(), public.super_restos_stats() from public, anon, authenticated;
grant execute on function public.super_comptes_list(), public.super_compte_role(uuid, uuid, text), public.super_compte_membre(uuid, uuid, boolean),
  public.super_compte_suspendre(uuid, boolean), public.super_compte_trace(uuid, text), public.super_stats(), public.super_restos_stats() to authenticated;

-- =============================================================================
--  MODULE COURSES (étape 1) : permissions et option du resto.
--  Courses = listes d'achats par magasin, mode magasin, compte rendu au responsable (étapes suivantes).
--  - Option du resto : restaurants.courses_actif (éteinte par défaut ; rien n'apparaît et la base refuse tout).
--  - Délégation : membres.courses_acces (faux par défaut). Le responsable la donne et la retire ; un employé ne peut ni se
--    l'accorder ni l'accorder à un autre (aucune écriture directe sur membres, tout passe par courses_acces_definir).
--  - Journal d'actions en ajout seul (courses_journal) : qui a fait quoi, quand.
--  Rejouable sans danger.
-- =============================================================================

alter table public.restaurants add column if not exists courses_actif boolean not null default false;
alter table public.membres add column if not exists courses_acces boolean not null default false;

-- Le module est-il allumé pour ce resto ?
create or replace function public.courses_on(p_resto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select courses_actif from public.restaurants where id = p_resto), false);
$$;

-- Puis-je utiliser Courses dans MON resto ? Module allumé ET (responsable OU membre actif avec accès).
create or replace function public.courses_peut() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    public.courses_on(public.current_resto())
    and (public.is_manager()
         or exists (select 1 from public.membres m
                     where m.user_id = auth.uid() and m.restaurant_id = public.current_resto() and m.actif and m.courses_acces)),
    false);
$$;

-- Journal d'actions (ajout seul).
create table if not exists public.courses_journal (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  acteur        uuid references auth.users (id) on delete set null,
  action        text not null check (length(action) between 1 and 60),
  cible         uuid,
  details       jsonb not null default '{}'::jsonb,
  at            timestamptz not null default now()
);
create index if not exists courses_journal_resto_idx on public.courses_journal (restaurant_id, at desc);
create or replace function public.courses_journal_immuable() returns trigger
language plpgsql as $$
begin
  raise exception 'journal en ajout seul' using errcode = '42501';
end;
$$;
drop trigger if exists courses_journal_fige on public.courses_journal;
create trigger courses_journal_fige before update or delete on public.courses_journal
  for each row execute function public.courses_journal_immuable();
drop trigger if exists courses_journal_fige_tout on public.courses_journal;
create trigger courses_journal_fige_tout before truncate on public.courses_journal
  for each statement execute function public.courses_journal_immuable();
alter table public.courses_journal enable row level security;
drop policy if exists courses_journal_select on public.courses_journal;
create policy courses_journal_select on public.courses_journal for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_on(restaurant_id) and public.is_manager());
revoke all on public.courses_journal from public, anon, authenticated;
grant select on public.courses_journal to authenticated;

-- Écrit au journal (usage interne : appelée par les fonctions du module, jamais par l'app).
create or replace function public.courses_log(p_resto uuid, p_action text, p_cible uuid, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.courses_journal (restaurant_id, acteur, action, cible, details) values (p_resto, auth.uid(), p_action, p_cible, coalesce(p_details, '{}'::jsonb));
$$;

-- Allumer / éteindre le module pour un resto (responsable de ce resto ou admin plateforme).
create or replace function public.resto_set_courses(p_resto uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_assert(p_resto);
  update public.restaurants set courses_actif = coalesce(p_actif, false), updated_at = now() where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  perform public.courses_log(p_resto, case when coalesce(p_actif, false) then 'module_allume' else 'module_eteint' end, null, '{}'::jsonb);
end;
$$;

-- Donner ou retirer l'accès Courses à un employé de MON resto (responsable seulement ; jamais pour soi-même).
create or replace function public.courses_acces_definir(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if v_resto is null or not public.is_manager() then raise exception 'réservé au responsable' using errcode = '42501'; end if;
  if not public.courses_on(v_resto) then raise exception 'module courses éteint' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'pas sur ton propre compte' using errcode = '22023'; end if;
  update public.membres set courses_acces = coalesce(p_on, false)
   where restaurant_id = v_resto and user_id = p_user and role = 'caissier';
  if not found then raise exception 'pas un employé de ton resto' using errcode = '42501'; end if;
  perform public.courses_log(v_resto, case when coalesce(p_on, false) then 'acces_donne' else 'acces_retire' end, p_user, '{}'::jsonb);
end;
$$;

-- Ce que l'app a besoin de savoir pour afficher ou cacher Courses (rien d'autre).
create or replace function public.courses_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('actif', public.courses_peut(), 'responsable', public.courses_peut() and public.is_manager());
$$;

-- Qui a l'accès Courses dans MON resto (responsable seulement). members_list() ne change pas : on évite de modifier sa signature.
create or replace function public.courses_acces_liste() returns table (user_id uuid, courses_acces boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.courses_acces
    from public.membres m
   where public.is_manager() and m.restaurant_id = public.current_resto();
$$;

-- La fiche complète (écran admin) donne aussi l'option Courses.
create or replace function public.resto_fiche(p_resto uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.restaurants;
begin
  perform public.admin_assert(p_resto);
  select * into r from public.restaurants where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  return jsonb_build_object(
    'id', r.id, 'slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs,
    'fuseau', r.fuseau, 'ouverture_min', r.ouverture_min, 'fin_service_min', r.fin_service_min, 'prep_min', r.prep_min, 'releve_min', r.releve_min,
    'categories', to_jsonb(r.categories), 'inscription_libre', r.inscription_libre, 'actif', r.actif, 'par_defaut', r.par_defaut,
    'stock_actif', r.stock_actif, 'zones_stock', to_jsonb(r.zones_stock), 'courses_actif', r.courses_actif,
    'rules', jsonb_build_object(
      'relance_delay_min', public.cfg(p_resto, 'relance_delay_min', 5),
      'relance_max', public.cfg(p_resto, 'relance_max', 6),
      'transfer_timeout_min', public.cfg(p_resto, 'transfer_timeout_min', 60),
      'bilan_reminder_min', public.cfg(p_resto, 'bilan_reminder_min', 10)),
    'nb_membres', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif),
    'nb_responsables', (select count(*) from public.membres m where m.restaurant_id = p_resto and m.actif and m.role = 'responsable'),
    'taches_par_categorie', coalesce((select jsonb_object_agg(c.category, c.n) from (select category, count(*) as n from public.tasks where restaurant_id = p_resto and not archived group by category) c), '{}'::jsonb),
    'produits_par_zone', coalesce((select jsonb_object_agg(c.zone, c.n) from (select zone, count(*) as n from public.stock_produits where restaurant_id = p_resto and not archive group by zone) c), '{}'::jsonb)
  );
end;
$$;

revoke all on function public.courses_on(uuid), public.courses_peut(), public.courses_log(uuid, text, uuid, jsonb), public.resto_set_courses(uuid, boolean),
  public.courses_acces_definir(uuid, boolean), public.courses_info(), public.courses_acces_liste(), public.resto_fiche(uuid) from public, anon;
grant execute on function public.courses_on(uuid), public.courses_peut(), public.resto_set_courses(uuid, boolean),
  public.courses_acces_definir(uuid, boolean), public.courses_info(), public.courses_acces_liste(), public.resto_fiche(uuid) to authenticated;
-- courses_log reste interne : aucun droit pour les rôles de l'app.
revoke execute on function public.courses_log(uuid, text, uuid, jsonb) from authenticated;

-- =============================================================================
--  MODULE COURSES (étape 2) : les magasins.
--  Un magasin = une liste de courses (Salamarket, Metro…). Les 4 magasins de départ sont créés quand on allume le module.
--  - Lecture : toute personne qui a accès à Courses (responsable, ou employé autorisé), dans son resto seulement.
--  - Écriture : responsable seulement, par des fonctions (aucune écriture directe sur la table), journalisée.
--  Rejouable sans danger.
-- =============================================================================

create table if not exists public.courses_magasins (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  nom            text not null check (length(btrim(nom)) between 1 and 40),
  ordre          integer not null default 0,
  rayons         text[] not null default array['Fruits et légumes', 'Boucherie', 'Poissonnerie', 'Frais', 'Surgelés', 'Épicerie', 'Boissons', 'Emballages', 'Hygiène', 'Autre'],
  fournisseur_id uuid references public.stock_fournisseurs (id) on delete set null,
  archive        boolean not null default false,
  created_at     timestamptz not null default now()
);
create unique index if not exists courses_magasins_nom_idx on public.courses_magasins (restaurant_id, lower(btrim(nom))) where not archive;
create index if not exists courses_magasins_resto_idx on public.courses_magasins (restaurant_id, archive, ordre);

alter table public.courses_magasins enable row level security;
drop policy if exists courses_magasins_select on public.courses_magasins;
create policy courses_magasins_select on public.courses_magasins for select to authenticated
  using (restaurant_id = public.current_resto() and public.courses_peut());
revoke all on public.courses_magasins from public, anon, authenticated;
grant select on public.courses_magasins to authenticated;

-- Le responsable de MON resto, module allumé : renvoie le resto, sinon refuse.
create or replace function public.courses_gerant() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_resto uuid := public.current_resto();
begin
  if v_resto is null or not public.is_manager() or not public.courses_on(v_resto) then
    raise exception 'réservé au responsable' using errcode = '42501';
  end if;
  return v_resto;
end;
$$;

-- Les 4 magasins de départ (interne). Ne fait rien si le resto a déjà des magasins, même archivés : éteindre puis rallumer ne duplique rien.
create or replace function public.courses_magasins_semer(p_resto uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.courses_magasins where restaurant_id = p_resto) then return; end if;
  insert into public.courses_magasins (restaurant_id, nom, ordre)
    select p_resto, m.nom, m.ordre from (values ('Salamarket', 0), ('Inter resto', 1), ('Metro', 2), ('Candy Market', 3)) as m (nom, ordre);
  perform public.courses_log(p_resto, 'magasins_crees', null, jsonb_build_object('nb', 4));
end;
$$;

-- Allumer / éteindre le module : à l'allumage, les magasins de départ sont créés.
create or replace function public.resto_set_courses(p_resto uuid, p_actif boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_assert(p_resto);
  update public.restaurants set courses_actif = coalesce(p_actif, false), updated_at = now() where id = p_resto;
  if not found then raise exception 'resto introuvable' using errcode = '42501'; end if;
  perform public.courses_log(p_resto, case when coalesce(p_actif, false) then 'module_allume' else 'module_eteint' end, null, '{}'::jsonb);
  if coalesce(p_actif, false) then perform public.courses_magasins_semer(p_resto); end if;
end;
$$;

-- Ajouter un magasin (20 au plus par resto).
create or replace function public.courses_magasin_creer(p_nom text, p_fournisseur uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); v_id uuid;
begin
  if length(v_nom) not between 1 and 40 then raise exception 'nom entre 1 et 40 caractères' using errcode = '22023'; end if;
  if (select count(*) from public.courses_magasins where restaurant_id = v_resto and not archive) >= 20 then raise exception '20 magasins au plus' using errcode = '22023'; end if;
  if p_fournisseur is not null and not exists (select 1 from public.stock_fournisseurs where id = p_fournisseur and restaurant_id = v_resto) then
    raise exception 'fournisseur introuvable' using errcode = '42501';
  end if;
  insert into public.courses_magasins (restaurant_id, nom, ordre, fournisseur_id)
    values (v_resto, v_nom, coalesce((select max(ordre) + 1 from public.courses_magasins where restaurant_id = v_resto), 0), p_fournisseur)
    returning id into v_id;
  perform public.courses_log(v_resto, 'magasin_cree', v_id, jsonb_build_object('nom', v_nom));
  return v_id;
end;
$$;

-- Renommer, lier à un fournisseur (ou délier : null), archiver ou restaurer.
create or replace function public.courses_magasin_modifier(p_id uuid, p_nom text, p_fournisseur uuid, p_archive boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant(); v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); m public.courses_magasins;
begin
  if length(v_nom) not between 1 and 40 then raise exception 'nom entre 1 et 40 caractères' using errcode = '22023'; end if;
  select * into m from public.courses_magasins where id = p_id and restaurant_id = v_resto for update;
  if not found then raise exception 'magasin introuvable' using errcode = '42501'; end if;
  if p_fournisseur is not null and not exists (select 1 from public.stock_fournisseurs where id = p_fournisseur and restaurant_id = v_resto) then
    raise exception 'fournisseur introuvable' using errcode = '42501';
  end if;
  if m.archive and not coalesce(p_archive, false)
     and (select count(*) from public.courses_magasins where restaurant_id = v_resto and not archive) >= 20 then
    raise exception '20 magasins au plus' using errcode = '22023';
  end if;
  update public.courses_magasins set nom = v_nom, fournisseur_id = p_fournisseur, archive = coalesce(p_archive, false) where id = p_id;
  perform public.courses_log(v_resto, case when coalesce(p_archive, false) and not m.archive then 'magasin_archive'
                                           when not coalesce(p_archive, false) and m.archive then 'magasin_restaure'
                                           else 'magasin_modifie' end, p_id, jsonb_build_object('nom', v_nom));
end;
$$;

-- Ordre d'affichage : la liste donne le nouvel ordre ; tous les magasins cités doivent être ceux de MON resto.
create or replace function public.courses_magasin_ordonner(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_resto uuid := public.courses_gerant();
begin
  if coalesce(array_length(p_ids, 1), 0) not between 1 and 40 then raise exception 'liste invalide' using errcode = '22023'; end if;
  if (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.courses_magasins where id = x and restaurant_id = v_resto)) then
    raise exception 'magasin introuvable' using errcode = '42501';
  end if;
  update public.courses_magasins m set ordre = o.n - 1 from unnest(p_ids) with ordinality as o (id, n) where m.id = o.id and m.restaurant_id = v_resto;
  perform public.courses_log(v_resto, 'magasins_ordonnes', null, '{}'::jsonb);
end;
$$;

revoke all on function public.courses_gerant(), public.courses_magasins_semer(uuid), public.resto_set_courses(uuid, boolean),
  public.courses_magasin_creer(text, uuid), public.courses_magasin_modifier(uuid, text, uuid, boolean), public.courses_magasin_ordonner(uuid[]) from public, anon, authenticated;
grant execute on function public.resto_set_courses(uuid, boolean), public.courses_magasin_creer(text, uuid),
  public.courses_magasin_modifier(uuid, text, uuid, boolean), public.courses_magasin_ordonner(uuid[]) to authenticated;
-- courses_gerant et courses_magasins_semer restent internes : aucun droit pour les rôles de l'app.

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

-- =============================================================================
--  MODULE COURSES (étape 4) : le mode magasin.
--  Pendant les courses, le téléphone note ce qui est fait (acheté, partiel, introuvable, rupture, trop cher, remplacé, oubli ajouté),
--  même sans réseau, puis envoie le lot au retour du réseau. Chaque action porte un identifiant : envoyée deux fois, elle n'est appliquée qu'une fois.
--  Une action sur un produit qui n'existe plus (supprimé, clôturé, autre resto) est ignorée sans casser le lot.
--  Rejouable sans danger.
-- =============================================================================

create table if not exists public.courses_actions (
  id            uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id       uuid references auth.users (id) on delete set null,
  at            timestamptz not null default now()
);
create index if not exists courses_actions_resto_idx on public.courses_actions (restaurant_id, at);
alter table public.courses_actions enable row level security;
revoke all on public.courses_actions from public, anon, authenticated;   -- interne : aucune lecture ni écriture directe

-- Applique un lot d'actions (200 au plus). Renvoie { appliquees, doublons, ignorees, ids } : `ids` = les actions traitées
-- (appliquées, déjà vues ou ignorées), que le téléphone peut retirer de sa file.
-- Action = { id, t, ligne, qte?, prix?, par?, magasin?, nom?, unite?, rayon? } avec t dans
-- achete | partiel | introuvable | rupture | trop_cher | remplace | annule | ajout.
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

revoke all on function public.courses_appliquer(jsonb) from public, anon, authenticated;
grant execute on function public.courses_appliquer(jsonb) to authenticated;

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

-- =============================================================================
--  MODULE COURSES : écran unique, rapide et utilisable sans réseau.
--  courses_appliquer (MÊME signature) comprend en plus :
--    - modifie  : modifier un produit de la liste (nom, quantité, unité, rayon, note) ;
--    - supprime : retirer un produit de la liste ;
--    - ajout    : accepte une « source » (manuelle, stock, oubli…) au lieu de toujours « oubli ».
--  Ainsi ajouter, modifier et supprimer fonctionnent aussi sans réseau (file du téléphone, rejouable).
--  Aucune table, aucune colonne, aucune donnée touchée. Rejouable sans danger.
-- =============================================================================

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
          perform public.courses_ligne_ajouter((a ->> 'magasin')::uuid, a ->> 'nom', (a ->> 'qte')::numeric, a ->> 'unite', a ->> 'rayon', a ->> 'note', coalesce(nullif(a ->> 'source', ''), 'oubli'), v_ligne);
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
          elsif v_t = 'modifie' then
            -- modifier un produit encore dans la liste (nom, quantité, unité, rayon, note) : mêmes règles que courses_ligne_modifier
            perform public.courses_ligne_modifier(v_ligne, a ->> 'nom', (a ->> 'qte')::numeric, a ->> 'unite', a ->> 'rayon', a ->> 'note');
          elsif v_t = 'supprime' then
            perform public.courses_ligne_supprimer(v_ligne);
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

revoke all on function public.courses_appliquer(jsonb) from public, anon, authenticated;
grant execute on function public.courses_appliquer(jsonb) to authenticated;

-- =============================================================================
--  DÉSIGNER UN RESPONSABLE (à faire ici, jamais dans l'app) :
--
--    update public.profiles set role = 'responsable' where email = 'toi@exemple.fr';
--
--  Pour le repasser caissier : même requête avec role = 'caissier'.
-- =============================================================================
