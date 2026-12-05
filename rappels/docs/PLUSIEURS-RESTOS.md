# Plusieurs restaurants dans une seule app

Objectif : chaque resto a sa marque, ses réglages et ses employés ; **un resto ne voit jamais les données d'un autre** ; #hb est le premier resto.

## Ce qui est en place (étapes 0 à 3 — invisible à l'écran)
- **Sauvegarde** : la migration copie d'abord chaque table dans le schéma `sauvegarde_2026_12_08` (invisible pour l'app).
  Une fois tout vérifié : `drop schema sauvegarde_2026_12_08 cascade;`
- **`restaurants`** : fiche de chaque resto (nom, sigle, adresse, logo, couleurs, fuseau, ouverture, fin de service, relève, catégories).
  #hb y entre avec ses valeurs actuelles et devient le **resto par défaut** (il accueille les nouveaux comptes en attendant les invitations, étape 4).
- **`membres`** : qui travaille où, avec quel rôle. Une personne peut être membre de plusieurs restos ; `profiles.restaurant_id` = son resto **actif**,
  `profiles.role` = son rôle **dans ce resto** (copie tenue à jour automatiquement).
- **`admins_plateforme`** : tes comptes d'administrateur global (créer des restos, étape 8). Ils ne lisent pas les données des restos.
- **`restaurant_id` sur 17 tables** (tâches, missions, statuts, transmissions, planning, bilans, notifications en attente, journal…) :
  rempli automatiquement par la base (jamais par l'app), puis **impossible à changer**.
- **Règles d'accès et fonctions** : toutes vérifient « membre de ce resto ». Le planificateur traite chaque resto à **ses** heures
  (relève, bilan, résumé du responsable) et chaque personne ne reçoit que les tâches et missions de **son** resto.
- **Réglages par resto** : `restaurant_config` (relances, délais…) ; vide au départ, chaque resto utilise alors les valeurs communes d'`app_config`.
  Relève : `restaurants.releve_min`. Compte de test : un par resto.

## Ce qui ne change pas
- Pour #hb : aucun écran, aucune donnée, aucun comportement ne change.
- La commande pour désigner un responsable marche toujours : `update public.profiles set role = 'responsable' where email = '…';`

## Limites connues (traitées aux étapes suivantes)
- La semaine type (`settings.schedule`) est une par personne : quelqu'un dans deux restos a la même semaine type dans les deux (les exceptions, elles, sont par resto).
- Horaires 11h–2h, relève 18h/18h30 et fuseau sont encore écrits dans le code de l'app : ils seront lus depuis la fiche du resto (étape 6).
- Les fonctions du planificateur (`push_*`) supposent un appel SANS compte connecté (c'est le cas : clé publique + secret).

## Preuves
`tests/multi-resto.test.ts` : deux restos remplis dans la même base ; chaque table et chaque fonction est vérifiée dans les deux sens
(lecture, écriture, forçage du resto, mode test, planificateur, bilans, résumés, changement de resto). `tests/tick-restos.test.ts` : chaque resto à son heure.

## Étape 4 — arrivée des employés (codes d'invitation)
- **Gestion → Équipe et accès** (responsable) : créer un code pour SON resto (rôle caissier ou responsable, valable 24 h / 7 j / 30 j,
  pour 1, 5 ou 20 personnes), le partager (lien `…/inscription?code=XXXXXXXX`), voir et annuler les codes en cours ;
  changer le rôle d'un membre, le retirer ou le réintégrer (jamais sur son propre compte) ; activer / couper l'**inscription sans code**.
- **Création de compte** : d'abord le code (déjà rempli avec le lien) ; « Je n'ai pas de code » reste possible.
  Avec un code valable, le compte arrive directement dans le bon resto avec le bon rôle.
- **Inscription sans code** : activée pour #hb pour ne rien changer aujourd'hui. Conseillé : la couper une fois les codes distribués.
  Coupée, un compte sans code n'est rattaché à aucun resto et l'app lui demande un code.
- **Compte existant** : Réglages → Mon restaurant → « Rejoindre un autre resto avec un code », et passer d'un resto à l'autre
  (un seul resto actif à la fois). Un lien d'invitation ouvert avec un compte déjà connecté mène à « Rejoindre ».
- **Sécurité** : codes de 8 caractères sans ambiguïté (~850 milliards de possibilités), illisibles directement (fonctions SQL seulement),
  usage unique ou limité, date d'expiration, annulables ; chaque responsable ne voit et ne gère que les codes et membres de SON resto.
  Preuves : `tests/invitations.test.ts`.
