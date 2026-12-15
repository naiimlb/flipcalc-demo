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
