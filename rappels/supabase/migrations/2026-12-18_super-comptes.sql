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
