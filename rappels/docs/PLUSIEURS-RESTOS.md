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
- ~~Horaires 11h–2h, relève 18h/18h30 et fuseau écrits dans le code~~ : lus depuis la fiche du resto depuis l'étape 6.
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

## Étape 5 — la marque vient de la fiche du resto
- **Lue en base, plus rien en dur** : nom, sigle (logo texte), logo (adresse https) et couleurs viennent de la fiche du resto.
  Il ne reste aucun « Hashtag Bangers » ni couleur rose écrite dans les écrans, le manifeste, le titre ou l'écran de démarrage.
- **Couleurs** : 7 variables (`--color-pink`, `-deep`, `-soft`, `ink`, `mute`, `line`, `canvas`) posées sur la page ; toutes les couleurs, ombres et cases à cocher
  les suivent. Une seule couleur principale suffit : les autres sont calculées. Texte blanc sur les boutons toujours lisible
  (la couleur est assombrie automatiquement si elle est trop claire).
- **Sécurité** : la fiche est validée avant usage (couleurs hexadécimales seulement, logo en https ou chemin du site, nom en texte brut) : une fiche piégée n'injecte rien.
- **Avant la connexion** : la fonction publique `brand_public(slug)` ne renvoie que nom, sigle, logo et couleurs d'UN resto (jamais la liste des restos, ni adresse ni horaires).
  Sans nom de resto, c'est le resto par défaut (#hb). Relue par le serveur toutes les 5 minutes.
- **Après la connexion** : l'app prend la marque du resto actif et la garde sur le téléphone ; au lancement suivant, couleurs, nom et sigle du dernier resto
  sont appliqués AVANT le premier affichage, même hors ligne.
- **Limite connue (étape 7)** : le tout premier lancement sur un téléphone neuf affiche la marque du resto par défaut (#hb) jusqu'à la connexion ;
  icône de l'écran d'accueil et images de démarrage iPhone restent celles d'aujourd'hui. Le lien d'installation propre à chaque resto règle les deux.
- **À venir (étape 8)** : l'écran admin pour modifier nom, logo et couleurs (avec aperçu et contrôle de lisibilité).

## Étape 6 — horaires, relève, fuseau et catégories viennent de la fiche du resto
- **Fiche du resto** (table `restaurants`) : `fuseau` (ex. Europe/Paris), `ouverture_min`, `fin_service_min` (avant l'ouverture = le lendemain,
  ex. 11h → 2h), `prep_min` (premières tâches, ex. 10h30), `releve_min` (relève Jour → Soir) et `categories`.
  #hb garde exactement ses valeurs : 11h → 2h, 10h30, relève actuelle, heure de Paris, Caisse / Salle / Stock / Hygiène / Autre.
- **Même calcul partout** : l'app, le planificateur (rappels, missions, bilans, fins d'équipe, résumés) et la base (journée de service,
  fin d'équipe, bilans enregistrés, transmissions) lisent la fiche. Un service qui passe minuit (18h → 4h) range l'après-minuit dans la
  journée de la veille ; un service de jour (8h → 16h) change de journée à minuit. Heure d'été / d'hiver gérée pour chaque fuseau.
  Le téléphone peut être réglé sur n'importe quel fuseau : l'app calcule toujours à l'heure du resto.
- **Écrans** : « Service en cours · 18h → 4h », heures proposées dans les formulaires (des premières tâches à la fin du service),
  heure proposée par défaut pendant le service, tâches « hors des horaires » d'après la fiche, heures proposées dans « Ma paie ».
- **Relève** (Réglages, responsable) : une liste au choix, toutes les demi-heures pendant le service (au moins 2 h après l'ouverture
  et 2 h avant la fin). La base accepte tout quart d'heure entre 1 h après l'ouverture et 1 h avant la fin. 18h00 et 18h30 restent possibles pour #hb.
- **Catégories** : celles de la fiche (20 au plus, 24 caractères au plus), « Autre » toujours présent. La base refuse une catégorie
  inconnue du resto ; une tâche qui garde une catégorie retirée depuis reste modifiable tant qu'on ne change pas sa catégorie.
- **Fiche toujours sûre** : la base refuse un fuseau inconnu, un service de moins d'1 h, des premières tâches après l'ouverture
  ou une relève hors du service, et range les catégories (sans doublon ni vide, « Autre » en dernier). Côté app, une valeur
  absente ou fausse reprend celle de #hb : jamais de calcul faux.
- **Mode test** : les vérifications du moteur tournent sur les horaires de référence (11h → 2h) quel que soit le resto actif.
- **Migration** : `supabase/migrations/2026-12-11_horaires.sql` (rejouable). Preuves : `tests/horaires.test.ts` (3 restos : #hb, « La Nuit » 18h → 4h
  relève 22h, « Midi » 8h → 16h à New York, heures d'été et d'hiver, base et app).
- **À venir (étape 8)** : l'écran admin pour modifier ces horaires et les catégories (aujourd'hui : la fiche en base).

## Étape 7 — installation par resto (lien, nom, icône, notifications)

- **Un lien par resto** : `https://<app>/r/<slug>` (le « slug » est l'adresse courte de la fiche du resto : `hb`, `chez-lea`…).
  La page affiche le nom, le logo et les couleurs du resto, les étapes d'installation (iPhone et Android) et « Ouvrir l'app ».
  Elle est visible connecté ou non. Un slug inconnu : page « introuvable » (jamais le resto d'un autre).
- **Lien d'invitation** : `https://<app>/r/<slug>?code=XXXXXXXX` → « Créer mon compte » (inscription avec le code déjà rempli) ou « J'ai déjà un compte ».
  L'ancien lien `/inscription?code=…` fonctionne toujours. Écran **Équipe et accès** : « Partager le lien d'installation » et « Partager le lien » d'un code utilisent ces adresses.
- **Ce que le téléphone installe** (lu à l'installation, sur la page du resto) :
  - nom sous l'icône = nom du resto (12 premières lettres), nom complet « <nom> — Rappels » ;
  - icône = le sigle du resto, en blanc (noir si sa couleur est trop claire) sur sa couleur principale, dessinée par le serveur
    (`/r/<slug>/icon/192|512|maskable-512|apple-touch|32`) ;
  - écran de lancement iPhone (13 modèles) = fond uni de sa couleur (`/r/<slug>/splash/launch-LxH.png`) ;
  - démarrage = `/r/<slug>/app`, qui retient le resto sur le téléphone (cookie `hb-resto`) puis ouvre l'app. `?to=/chemin` : où aller ensuite (chemin de l'app seulement).
  - identité de l'app (`id`) = `/r/<slug>` : deux restos = deux installations possibles sur le même téléphone.
- **Resto retenu** : le cookie `hb-resto` (posé par `/r/<slug>/app`, puis mis à jour quand on change de resto actif) sert seulement à choisir
  le nom, l'icône et les couleurs servis par le serveur. Les **données** dépendent toujours du compte connecté.
  Sans cookie : resto par défaut. `/manifest.webmanifest` (adresse historique) sert le manifeste du resto par défaut.
- **Notifications** : la notification porte l'icône du resto de la personne ; si elle travaille dans plusieurs restos, le nom du resto
  précède le texte (« Chez Léa · 12h00 · Caisse »). Migration : `supabase/migrations/2026-12-12_installation.sql`
  (le planificateur reçoit nom, adresse courte et nombre de restos de chaque personne ; aucune table ne change).
- **Limites** (propres aux téléphones, pas à l'app) :
  - le nom et l'icône d'une app **déjà installée** ne changent pas : il faut la réinstaller depuis le lien du resto
    (les installations actuelles de #hb continuent de marcher telles quelles) ;
  - sur iPhone, l'app installée a son propre stockage : on se connecte une fois dans l'app installée ;
  - l'icône est le sigle du resto ; l'image du logo (téléversée à l'étape 8) pourra la remplacer.

## Étape 8 — écran d'administration (tout se règle depuis l'app)

- **Qui peut quoi** (vérifié par la base, pas seulement par l'écran) :
  - le **responsable** règle **son** resto : `Réglages → ⚙️ Administration du resto` (`/admin`) ;
  - l'**administrateur plateforme** (toi) voit en plus `Réglages → 🏢 Tous les restos` (`/admin/restos`) : liste, création d'un resto,
    nouveau code responsable, lien d'installation, et « ⚙️ Régler » pour ouvrir l'écran d'un resto (`/admin?resto=<id>`, avec un bandeau
    qui rappelle qu'on règle un autre resto) ;
  - un **caissier** n'a aucun accès (message « Réservé au responsable »). L'admin plateforme **ne voit aucune donnée métier** (tâches, caisse, paie) d'un resto.
- **Les 5 cartes** de `/admin` :
  1. **Identité** : nom, sigle (1–6 caractères), logo, couleur principale. Aperçu en direct de l'app avec cette couleur ; contrôles de lisibilité
     (blanc sur les boutons ≥ 3, petits textes ≥ 4,5) : si la couleur est trop claire, on l'explique et on montre la correction proposée.
  2. **Horaires** : fuseau, ouverture, fin de service, début de préparation, relève (même contrôles que la base : service ≥ 1 h, relève dans le service…).
  3. **Règles et alertes** : relance (délai, nombre), délai d'un transfert, rappel du bilan. Chaque resto a ses valeurs ; sans réglage, celles de l'app.
  4. **Catégories de tâches** : ajouter, renommer (les tâches suivent), réordonner, retirer. « Autre » reste toujours en dernier ;
     une catégorie encore utilisée par des tâches actives ne peut pas être retirée.
  5. **Équipe et accès** : lien vers la liste des employés (`/membres`), inscription libre, lien d'installation à partager.
- **Logo** : bucket public `logos` (PNG, JPEG ou WebP, 1 Mo max ; réduit à 512 px dans le téléphone). Fichier rangé dans le dossier **du resto**
  (`logos/<id du resto>/logo-<date>.png`) ; seul un responsable de ce resto (ou l'admin plateforme) peut y écrire. L'adresse enregistrée sur la
  fiche doit pointer vers ce dossier, sinon la base la refuse. Les anciens fichiers sont supprimés après l'enregistrement.
- **Création d'un resto** (admin plateforme) : nom, adresse courte (proposée depuis le nom, vérifiée : lettres minuscules, chiffres, tirets ; `admin` et `api` réservés),
  sigle (proposé), couleur. Le resto est créé **sans inscription libre**, avec un **code responsable** valable 30 jours, à donner à la personne
  (lien d'inscription prêt à envoyer). Ses horaires sont ceux par défaut (11 h–2 h, Europe/Paris), modifiables ensuite.
- **Migration** : `supabase/migrations/2026-12-13_admin.sql` (fonctions `resto_fiche`, `resto_update_*`, `resto_set_*`, `admin_*`, bucket `logos` + 4 règles de stockage). **À appliquer seulement sur demande.**
- **Limites** :
  - l'adresse courte (slug) ne change plus après la création (elle sert de lien d'installation) ;
  - le nom, la couleur et le logo changent **tout de suite dans l'app** ; le manifeste et les icônes servis par le serveur se rafraîchissent sous ~5 minutes ;
  - le nom et l'icône d'une app **déjà installée** ne changent pas (réinstaller depuis le lien) ;
  - l'icône d'installation reste le sigle sur la couleur du resto (le logo téléversé sert dans l'app).
- **Preuves** : `tests/admin.test.ts` (24 tests SQL réels : droits, validations, règles, catégories, création), `tests/admin-lib.test.ts` (19), e2e navigateur (34 contrôles : responsable, caissier, admin plateforme, création d'un resto).

## Étape 9 — module stock et commandes (repris de « Commande Express »)

- **Une option du resto** : `Réglages → Administration → Stock et commandes` allume le module pour CE resto et règle ses **zones de rangement**
  (Frigo, Congélateur, Sec, Boissons, Emballages par défaut ; 1 à 12 zones). Éteint (c'est le cas partout au départ, #hb compris), rien n'apparaît dans l'app
  et la base refuse tout. Éteindre ne supprime rien : les produits reviennent en rallumant.
- **Qui peut quoi** (vérifié par la base) :
  - **tout membre** (caissier compris) : voir les produits et **compter le stock** (`/stock`) ;
  - **responsable** : produits, fournisseurs, commande proposée, envoi, historique (`/stock/commande`, `/historique`, `/produits`, `/fournisseurs`) ;
  - les **fournisseurs et commandes** (numéros, emails) ne sont lisibles que par le responsable de ce resto ; l'admin plateforme ne voit **aucune** donnée de stock.
- **Entrée** : carte « 📦 Stock » sur l'accueil (si le module est allumé) ; l'onglet « Gestion » reste actif pour le responsable.
- **Commande proposée** : `quantité = max(0, cible − stock)` arrondie au **colis entier du dessus**. Lignes groupées par fournisseur, quantités modifiables (± un colis),
  date de livraison. Envoi par **WhatsApp, SMS, email ou copie** : aucun message ne passe par un serveur, on ouvre l'app du téléphone.
  Le lien s'ouvre d'abord (sinon le téléphone le bloque), la commande est enregistrée juste après ; si l'enregistrement échoue, un bouton « Réessayer » le refait sans renvoyer le message.
- **Historique** : statut brouillon / envoyée / reçue ; « Reçue » propose d'ajouter les quantités au stock (une seule fois). Les noms des produits sont figés dans la commande :
  supprimer un produit ne casse pas l'historique.
- **Kits de départ** (fast-food, snack) : produits dans les zones du resto, stock à 0, fournisseurs **sans aucune coordonnée** (jamais de faux numéro : on n'envoie pas une vraie commande à un faux contact).
- **Garanties de la base** : chaque ligne porte le resto (posé par la base, immuable) ; un produit ne peut venir que d'un fournisseur du même resto et d'une zone du resto ;
  « compté par / le » ne s'écrit que par l'inventaire ; une zone qui contient des produits ne peut être ni retirée ni renommée.
- **Migration** : `supabase/migrations/2026-12-14_stock.sql` (4 tables, règles RLS, `stock_compter`, `stock_commande_enregistrer`, `stock_commande_statut`, `resto_set_stock`, `stock_info`, fiche admin complétée). **À appliquer seulement sur demande.**
- **Limites** : le stock se met à jour en ligne (pas de mode hors connexion : un message d'erreur clair s'affiche et la valeur revient) ; pas de prix ni de totaux ; le stock ne baisse pas tout seul avec les ventes (on compte).
- **Preuves** : `tests/stock.test.ts` (21 tests SQL réels : option, droits par rôle, étanchéité entre restos, validations, commandes, réception), `tests/stock-lib.test.ts` (17), e2e navigateur (49 contrôles : inventaire, commande, envoi, échec et réessai, historique, produits, kits, fournisseurs, caissier, admin).

## Étape 10 — essai réel d'un second resto (sur la vraie base)

Parcours complet joué sur la base de production, **dans une transaction annulée à la fin** (rien n'est resté : ni resto, ni compte, ni donnée) :

1. Un admin plateforme (compte temporaire) crée « Chez Test E2E » : il obtient un code responsable, et ne voit ni tâches ni stock du resto (il n'en est pas membre).
2. Un responsable s'inscrit avec ce code : il arrive dans le nouveau resto, pas dans #hb. Il règle identité, horaires, règles, catégories et stock, puis crée tâches (même en demandant #hb, la tâche reste dans son resto), mission, fournisseur, produit et commande.
3. Il invite un caissier avec un code à usage unique : le caissier voit les tâches et les produits de son resto, compte le stock (enregistré avec son nom), coche une tâche, et ne voit ni fournisseurs ni commandes.
4. **Étanchéité dans les deux sens**, jouée avec les vrais comptes de #hb (responsable et caissier, en lecture) : zéro tâche, coche, mission, stock ou profil de l'autre resto ; modification et commande de l'autre resto refusées ; liste d'équipe sans personne de l'autre resto.
5. Marque publique : chaque adresse donne SON resto. Planificateur de notifications : le second resto est connu avec ses propres heures, et ses tâches ne vont qu'à ses membres.
6. **#hb inchangé** : tâches, coches, missions, membres, planning et fiche identiques avant / après.

Résultat : **36 contrôles sur 36**. Deux contrôles (« un responsable #hb ne crée pas de resto », « n'éteint pas le stock de B ») sont d'abord sortis KO parce que le seul responsable de #hb est aussi l'**admin plateforme** : ses droits d'admin sont voulus. Rejoués avec un responsable #hb ordinaire, ils sont refusés (`42501`) comme prévu.

Reste à vérifier à la main : l'envoi d'un vrai logo depuis ton compte, et l'allumage du stock pour #hb (écran Admin) quand tu le souhaites. Aucune migration ni déploiement pour cette étape.
