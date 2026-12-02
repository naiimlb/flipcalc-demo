-- =============================================================================
--  MA PAIE : chaque personne (caissier ET responsable) note ses heures, ses livraisons et ses avances, et l'app calcule
--  ce qu'elle a gagné par jour et ce qu'elle touchera à la fin du mois.
--
--  CONFIDENTIALITÉ : tout est STRICTEMENT PERSONNEL. Chaque table n'est lisible et modifiable que par son propriétaire
--  (user_id = auth.uid()). AUCUNE exception pour le rôle « responsable » : aucune policy ne parle de is_manager().
--  Aucune de ces données n'est lue par le suivi du service, le planning de l'équipe, le mode Test ni le journal d'anomalies.
--
--  À coller dans Supabase → SQL Editor → New query → Run. Idempotente, ne supprime rien.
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
