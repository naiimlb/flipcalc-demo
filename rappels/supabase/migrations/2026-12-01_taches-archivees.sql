-- =====================================================================================================
--  TÂCHES CRÉÉES AUTREFOIS PAR DES CAISSIERS — à lancer APRÈS 2026-12-01_roles-planning.sql
--  (la migration les a ARCHIVÉES : rien n'est supprimé, elles ne sont plus affichées ni rappelées.)
-- =====================================================================================================

-- 1) Les lister (qui les avait créées, quand, et si elles étaient actives).
select t.id, p.prenom as cree_par, t.title as titre, t.at_time as heure, t.team as equipe,
       t.days as jours, t.once_date as date_unique, t.paused as en_pause, t.created_at as creee_le
  from public.tasks t
  join public.profiles p on p.id = t.user_id
 where t.archived and not t.is_test and p.role = 'caissier'
 order by p.prenom, t.at_time, t.title;

-- 2) (Facultatif) En reprendre UNE comme vraie tâche du responsable — remplace l'email et le titre :
--    insert into public.tasks (user_id, title, category, at_time, days, once_date, team, remind, repeat_every, end_time, until_done, note)
--    select (select id from public.profiles where email = 'toi@exemple.fr'),
--           t.title, t.category, t.at_time, t.days, t.once_date, t.team, t.remind, t.repeat_every, t.end_time, t.until_done, t.note
--      from public.tasks t where t.archived and t.title = 'Titre exact de la tâche';
--    (Plus simple : dans l'app, Tâches → « Tâches archivées » → « En faire une nouvelle tâche ».)

-- 3) (Facultatif) Annuler l'archivage de TOUT (déconseillé : les caissiers ne gèrent plus de tâches) :
--    update public.tasks set archived = false where archived and not is_test;
