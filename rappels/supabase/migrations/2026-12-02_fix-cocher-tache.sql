-- =====================================================================================================
--  CORRECTIF « Pas enregistré » quand on coche une tâche  (idempotent, ne supprime rien, indépendant des autres migrations)
--
--  Cause : l'app coche une tâche par un UPSERT (INSERT … ON CONFLICT DO UPDATE) sur public.task_done, mais le rôle
--  « authenticated » n'avait que SELECT / INSERT / DELETE sur cette table. Postgres refuse alors TOUT l'upsert avec
--  « 42501 permission denied for table task_done » (HTTP 403), même pour une ligne qui n'existe pas encore.
--  La policy RLS (task_done_own : « c'est ma ligne et je peux agir sur la tâche ») reste la vraie protection.
-- =====================================================================================================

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
