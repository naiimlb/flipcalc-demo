-- OPTIONNEL — rien n'est converti automatiquement. À lancer SEULEMENT si tu es d'accord.
--
-- 1) REPÉRER les tâches qui ressemblent à des missions (routines répétées toutes les X minutes, ou « tour de table », « vérif… »).
--    Cette requête ne modifie rien.
select id, title, at_time as debut, end_time as fin, repeat_every as toutes_les_min, days as jours, team as equipe, paused as en_pause
  from public.tasks
 where not is_test and not archived and once_date is null
   and (repeat_every is not null
        or title ~* '(tour de table|v[ée]rifi|contr[ôo]le|poubelle|sauce|temp[ée]rature|stock)')
 order by title;

-- 2) CONVERTIR une tâche en mission (exemple, à adapter) : crée la mission avec les mêmes jours, équipe et fréquence,
--    puis MET LA TÂCHE EN PAUSE (elle n'est pas supprimée : tu peux la reprendre ou la supprimer toi-même plus tard).
--    Remplace les identifiants par ceux que tu veux convertir, puis retire les « -- » devant le bloc.
--
-- with src as (
--   select * from public.tasks where id in ('00000000-0000-0000-0000-000000000000')   -- ← les tâches à convertir
--      and repeat_every is not null and end_time is not null
-- ), ins as (
--   insert into public.missions (user_id, title, days, team, mode, every_min, start_time, end_time)
--     select user_id, title, days, team, 'interval', repeat_every, at_time, end_time from src
--   returning id
-- )
-- update public.tasks set paused = true where id in (select id from src);
