-- =====================================================================================================
--  CORRECTIF « Impossible d'enregistrer cet appareil » quand on active les notifications (idempotent, ne supprime rien)
--
--  Cause : l'app enregistrait l'appareil par un UPSERT (INSERT … ON CONFLICT DO UPDATE) qui modifie aussi user_id et endpoint,
--  alors que « authenticated » n'avait le droit de modifier que p256dh et auth_key ⇒ « 42501 permission denied for table
--  push_subscriptions » (HTTP 403). Résultat : aucun appareil n'a jamais pu s'abonner, donc aucune notification.
-- =====================================================================================================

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
