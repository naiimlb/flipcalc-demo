-- =============================================================================
--  ÉTAPE 2 / 2 — SUPPRIMER les tâches d'exemple (à lancer APRÈS avoir lu la liste de l'étape 1).
--  À coller dans Supabase → SQL Editor → Run. Supprime EXACTEMENT les lignes de l'étape 1 (même condition),
--  et ce qui en dépend (historique, tâches faites…). Les autres tâches ne sont pas touchées. Peut être relancée.
--  Aucune tâche d'exemple n'est recréée : l'app n'en propose plus.
-- =============================================================================
with seed (title, category, at_time, note) as (
  values
    -- 1re version de l'app (maquette 19h–3h)
    ('Ouvrir la caisse',                          'Caisse',  '19:00', null),
    ('Vérifier le fond de caisse',                'Caisse',  '19:05', 'Compte les billets et les pièces, note le total.'),
    ('Réappro sauces et gobelets',                'Stock',   '21:00', null),
    ('Nettoyer le comptoir',                      'Hygiène', '23:00', null),
    ('Vérif frigo boissons',                      'Stock',   '00:30', 'Réassortir canettes et bouteilles, vérifier les dates.'),
    ('Clôture caisse',                            'Caisse',  '02:30', 'Ticket Z, comptage, mise en coffre.'),
    -- 2e version (équipes Jour / Soir, horaires 11h–2h)
    ('Ouvrir la caisse + fond de caisse',         'Caisse',  '10:50', 'Compte les billets et les pièces, note le total.'),
    ('Mise en place comptoir',                    'Salle',   '11:00', null),
    ('Réappro sauces et gobelets',                'Stock',   '14:00', null),
    ('Nettoyage comptoir',                        'Hygiène', '16:30', null),
    ('Transmission à l''équipe du soir',          'Caisse',  '17:45', 'Passe les consignes et le point caisse.'),
    ('Transmission à l''équipe du soir',          'Caisse',  '18:15', 'Passe les consignes et le point caisse.'),
    ('Vérifier le fond de caisse après relève',   'Caisse',  '18:05', null),
    ('Vérifier le fond de caisse après relève',   'Caisse',  '18:35', null),
    ('Réappro sauces et gobelets',                'Stock',   '20:30', null),
    ('Nettoyage comptoir',                        'Hygiène', '22:30', null),
    ('Vérif frigo boissons',                      'Stock',   '00:30', 'Réassortir canettes et bouteilles, vérifier les dates.'),
    ('Clôture caisse',                            'Caisse',  '01:30', 'Ticket Z, comptage, mise en coffre.')
), exemples as (
  select t.id, t.user_id, t.title, t.category, t.at_time, t.team, t.note, t.created_at
    from public.tasks t
   where exists (select 1 from seed s where s.title = t.title and s.category = t.category and s.at_time = t.at_time and s.note is not distinct from t.note)
     and not t.is_test                                   -- jamais une tâche du mode test
     and t.assigned_by is null                           -- jamais une tâche assignée par le responsable
     and t.once_date is null and t.repeat_every is null  -- les exemples n'avaient ni date unique ni répétition
     and cardinality(t.days) = 7                         -- … et tombaient tous les jours
     and not exists (select 1 from public.task_shares x where x.task_id = t.id)      -- jamais une tâche partagée
     and not exists (select 1 from public.task_transfers x where x.task_id = t.id)   -- ni transmise
)
delete from public.tasks
 where id in (select id from exemples)
returning id, title as titre, at_time as heure;
