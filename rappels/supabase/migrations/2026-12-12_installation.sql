-- =============================================================================
--  INSTALLATION PAR RESTO (étape 7) : le planificateur connaît le nom et l'adresse courte de chaque resto, et le nombre
--  de restos de chaque personne : les notifications portent l'icône du resto (et son nom si la personne en a plusieurs).
--  Aucune table ne change : seule la fonction de lecture du planificateur est complétée.
-- =============================================================================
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
