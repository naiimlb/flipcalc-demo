-- Marque d'un resto (nom, sigle, logo, couleurs), lisible SANS compte : l'écran de démarrage et l'installation de l'app
-- en ont besoin avant la connexion. Ne renvoie QUE ces 4 champs d'UN resto, jamais la liste des restos.
-- À coller dans Supabase (SQL Editor) puis « Run ». Rejouable sans risque. Ne modifie ni ne supprime aucune donnée.
create or replace function public.brand_public(p_slug text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', r.slug, 'nom', r.nom, 'sigle', r.sigle, 'logo_url', r.logo_url, 'couleurs', r.couleurs)
    from public.restaurants r
   where r.actif and ((p_slug is null and r.par_defaut) or (p_slug is not null and r.slug = lower(btrim(p_slug))))
   limit 1;
$$;
revoke all on function public.brand_public(text) from public;
grant execute on function public.brand_public(text) to anon, authenticated;
