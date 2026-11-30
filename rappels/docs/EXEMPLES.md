# Plus aucune tâche d'exemple

L'app ne crée, ne propose et ne pré-remplit **aucune tâche** : un compte neuf démarre à zéro, le formulaire de création est vide, et seules apparaissent **tes tâches** et celles qu'un collègue **te partage ou te transmet**. Les tâches créées par le mode test (`is_test`) sont séparées des vraies et n'apparaissent que dans la section **Test**.

## Nettoyer une base qui contient encore d'anciens exemples

Deux requêtes à coller dans Supabase → SQL Editor, **dans l'ordre** :

1. `supabase/migrations/2026-11-30_exemples-1-verifier.sql` — un `SELECT` qui **ne modifie rien** : la liste de ce qui sera supprimé (compte, titre, heure…). Relis-la.
2. `supabase/migrations/2026-11-30_exemples-2-supprimer.sql` — supprime **exactement** cette liste (même condition) et affiche ce qui est parti. Relançable sans effet.

**Garde-fous** : une tâche n'est ciblée que si titre, catégorie, heure et note correspondent **exactement** à un ancien exemple (18 modèles, anciennes versions comprises), qu'elle tombe tous les jours, sans date unique ni répétition, qu'elle n'est ni assignée, ni partagée, ni transmise, et qu'elle n'est pas `is_test`. Une tâche que tu as créée ou modifiée (autre heure, autre note…) n'est jamais ciblée. Prouvé sur le vrai schéma dans `tests/examples-cleanup.test.ts`.

## Sur les téléphones

Les anciennes tâches d'exemple gardées dans le stockage du téléphone (identifiants `ex-…`) sont effacées au prochain affichage et ne sont jamais proposées à l'import ; tes propres tâches locales restent importables.

## Vérifier

1. Crée un **nouveau compte** : Aujourd'hui, Semaine, Mes tâches et Aperçu affichent « Aucune tâche pour l'instant. Appuie sur + pour en créer une. » avec un gros bouton « + Créer une tâche ».
2. Ouvre **ton compte** : seules tes tâches sont là.
