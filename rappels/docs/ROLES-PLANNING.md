# Rôles et planning

**Seul le responsable crée, modifie, duplique, met en pause et supprime les tâches.** Chaque caissier remplit **son** planning ; les tâches lui arrivent automatiquement d'après ce planning.

SQL : `supabase/schema.sql` (section « RÔLES ET PLANNING ») et migration prête à coller : `supabase/migrations/2026-12-01_roles-planning.sql`. Liste des anciennes tâches de caissiers : `supabase/migrations/2026-12-01_taches-archivees.sql`.

> ⚠️ **Avant de lancer la migration**, assure-toi que ton compte est bien « responsable » (`update public.profiles set role = 'responsable' where email = 'toi@exemple.fr';`). Sinon plus personne ne pourrait créer de tâche. La migration ne supprime rien.

## Le responsable travaille aussi en salle

Le responsable **est aussi caissier** : il a **son propre planning** (Réglages → « Mon planning », ou onglet Équipe), reçoit les tâches de son équipe **comme un caissier** (rappels, Fait / Plus tard / Refuser, bilan de fin de service, historique) et apparaît dans le **Suivi du service** (« Naïm (toi) ») et dans le **Planning équipe**. Sur son accueil : **Mes tâches** (d'après son planning), puis **Suivi du service**. Planning vide ou repos : aucune tâche pour lui non plus. Il reste le seul à créer / modifier les tâches. SQL : `supabase/migrations/2026-12-03_responsable-travaille.sql`.

## Fin de service : bilan enregistré, mode repos

À la **fin de l'équipe** de chaque personne qui travaille (caissiers **et** responsable), le serveur **enregistre le bilan** tout seul (table `service_closures` : faites / non faites / refusées / transmises / abandonnées + liste des non faites), une seule fois par personne, journée et équipe (rattrapé jusqu'à 1 h après si le planificateur a eu du retard). Équipe Jour : à la relève (18h00/18h30) ; équipe Soir : à 2h00.
Ensuite **Aujourd'hui** passe en **mode repos** : « ✅ Service terminé · Bilan enregistré à 18h31 · X faites · Y non faites », bouton **Voir le bilan**, et **« Tes tâches reviennent à ton prochain jour de travail : mardi 1 décembre · Équipe jour »** (d'après ton planning). La liste du service reste consultable (« Revoir les tâches »). Pour l'équipe Soir, le mode repos dure de 2h jusqu'au début de son prochain service. Jour de repos ou planning vide : même principe, avec le prochain jour de travail affiché. SQL : `supabase/migrations/2026-12-05_fin-de-service.sql`.

## Ce que fait chaque rôle

| | Responsable | Caissier |
|---|---|---|
| Créer / modifier / dupliquer / pause / supprimer une tâche | ✅ (écran **Tâches**) | ❌ (refusé aussi par la base, même par l'API) |
| Fréquence des rappels (une fois, toutes les 15/30/45/60 min ou libre, début/fin, jusqu'à fait) | ✅ | ❌ |
| Agir sur une tâche reçue : Fait · Rappelle-moi plus tard · Refuser · Je m'en occupe | ✅ (d'après son planning) | ✅ |
| Bilan : Transmettre au prochain caissier · Laisser tomber | – | ✅ |
| Mon planning (semaine type + un jour qui change) | ✅ le sien | ✅ le sien, jamais un jour passé |
| Planning équipe (tous les caissiers, correction, historique) | ✅ | ❌ |
| Suivi du service (statut de chaque caissier) | ✅ | ❌ (jamais les statuts des autres) |
| Heure de relève 18h00 / 18h30 | ✅ réglage unique pour tous | lecture seule |

## Créer une tâche (responsable)

Titre, note, heure, **répéter** (L M M J V S D) ou **une seule date**, fréquence des rappels. **Pour qui** : Équipe Jour · Équipe Soir · Les deux, ou **un caissier précis**. Mode : **Chacun la fait** ou **Un seul s'en occupe** (le premier qui la prend arrête les rappels des autres, qui voient « Prénom s'en occupe »). L'aperçu en français se met à jour en direct : « Tous les jours, équipe soir, à 22h30. Rappel toutes les 30 min jusqu'à ce que ce soit fait. »

## Qui reçoit quoi, quel jour

Un caissier reçoit (et voit) une tâche **un jour donné** seulement si : la tâche tombe ce jour-là, elle le vise (ou vise son équipe), et **son planning de ce jour** correspond à l'équipe (Jour → tâches Jour + « les deux », Soir → Soir + « les deux »). **Repos** = rien. **Planning pas rempli = aucune tâche** + bandeau « Remplis ton planning pour recevoir tes tâches ». Écran vide : « Aucune tâche pour l'instant. Repose-toi ou vérifie ton planning. »

Le planning d'un jour = **l'exception de ce jour** si elle existe, sinon **la semaine type**. Les changements s'appliquent immédiatement (écran, rappels du serveur). Horaires 11h–2h : une tâche après minuit appartient à la journée de la veille.

Quand un caissier change sa **semaine type**, les 14 derniers jours sont figés avec l'ancien planning : le passé ne change jamais.

## Suivi, notifications du responsable

- **Suivi du service** (accueil du responsable et `/suivi`) : pour la journée, chaque tâche et le statut de chaque caissier concerné — À faire · Vue · Reportée · Faite · Refusée · Transmise · Abandonnée · Non faite — avec l'heure du dernier changement.
- Notifications du responsable (réglage **Réglages → Me prévenir**, activé par défaut) : un caissier **refuse** une tâche ; un caissier change son planning pour **aujourd'hui ou demain** ; **résumé des tâches non faites** à la fin de chaque équipe (une seule fois, rien s'il ne reste rien).
- **Planning équipe** (`/equipe`) : tous les caissiers sur la semaine, plannings **pas remplis** en rose, correction d'une case, **historique** (qui, quand, avant → après).

## Données existantes

Rien n'est supprimé. Les tâches créées par des caissiers sont **archivées** (invisibles, jamais rappelées) : liste avec `2026-12-01_taches-archivees.sql` ou dans **Tâches → Tâches archivées** (bouton « En faire une nouvelle tâche »). Les tâches que le responsable avait assignées à un caissier précis deviennent des tâches du responsable **ciblées** sur ce caissier. Les tâches de test restent `is_test`, créées par le responsable seul.

## Sécurité

Règles dans la base (RLS), pas seulement dans l'écran : `tasks_insert_manager`, `tasks_update`, `tasks_delete` réservées au responsable ; `planning_days_*` : chacun écrit **le sien**, jamais un jour passé ; fonctions `service_overview`, `team_planning`, `planning_set_day/week`, `set_handover` refusées aux caissiers ; `occ_act` refusée si la tâche ne vous est pas destinée ce jour-là d'après votre planning. Tests : `tests/roles-planning.test.ts` (contre le vrai schéma).

## Tester avec 2 comptes

1. Compte A = **caissier**, compte B = **responsable** (deux fenêtres qui ne partagent pas leurs données, ou navigation privée). Si besoin : `update public.profiles set role = 'responsable' where email = 'b@exemple.fr';`
2. **A** → onglet **Planning** → « Ma semaine type » → touche **Soir** sur les 7 jours. (Avant, Aujourd'hui affichait « Remplis ton planning… ».)
3. **B** → onglet **Tâches** → **+ Nouvelle tâche** : titre « Vérifier la caisse », « Équipe soir », heure proche. Lis l'aperçu en français, **Créer la tâche**. *(B voit aussi le changement de planning de A dans Planning équipe → historique, et A dans le Suivi.)*
4. **A** → Aujourd'hui : la tâche **arrive** (et la notification part à l'heure). A n'a ni « + » ni modification possible.
5. **A** → Planning → « Un jour qui change » → **aujourd'hui = Repos**. Aujourd'hui : « Tu es de repos… Aucune tâche pour l'instant. » — plus rien reçu, plus de rappel.
6. **B** reçoit « 📅 A a changé son planning » et le voit dans **Planning équipe → Historique** (Soir → Repos, par A, heure) ; le **Suivi** n'affiche plus A pour cette tâche aujourd'hui.
7. Refus : A (de nouveau « Soir ») ouvre la tâche → **Refuser** → B est prévenu « A a refusé… » et voit « Refusée » dans le Suivi.
