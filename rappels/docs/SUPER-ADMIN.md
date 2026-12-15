# Super admin

Le super admin est le « cerveau » de la plateforme. C'est un compte **à part**, membre d'aucun resto. Il est distinct du responsable de #hb.

| Rôle | Ce qu'il gère |
| --- | --- |
| Super admin | Toute la plateforme : restos, comptes, formules, annonces, support, statistiques. |
| Responsable | Son resto, et lui seul. |
| Employé | Seulement ce que son responsable autorise. |

## Étape 11 — fondations (base de données)

**Migration** : `supabase/migrations/2026-12-15_super-admin.sql` (aussi dans `schema.sql`). **À appliquer seulement sur demande.**

### Entrée par code
- L'entrée se fait par un **code d'accès seul**, sans email. C'est un choix du propriétaire. Le code n'est **jamais écrit dans le dépôt** : la base n'en garde qu'un hash bcrypt.
- Le code est vérifié par `super_entree(secret, code, empreinte)`. Seule une route serveur de l'app peut l'appeler, car il faut le secret `super_gate_secret`, rangé dans le coffre de Supabase et dans une variable secrète de Vercel.
- L'adresse de l'appareil n'est jamais gardée en clair. La base ne voit qu'une empreinte, calculée par le serveur avec le secret.

### Blocages
- **5 essais ratés depuis un appareil** : cet appareil est bloqué 15 min, même avec le bon code.
- **10 essais ratés en 1 h**, tous appareils confondus : l'entrée est fermée 1 h pour tout le monde.
- Chaque essai raté, chaque blocage et chaque entrée réussie est écrit dans le journal.

### Session
- Code bon : le mot de passe du compte technique est remplacé par une valeur aléatoire à usage unique, renvoyée au serveur seul. Le serveur ouvre la session. Un ticket de 2 min, à usage unique, l'enregistre dans `super_sessions`.
- `is_super_admin()` n'est vrai **que** pour ce compte, avec **sa session enregistrée**, ni fermée ni expirée. Durée : 8 h par défaut.
- Une seule session ouverte à la fois. Une sortie ou une expiration retire tout pouvoir, même si le navigateur garde ses cookies.

### Ce que le super admin voit
- Le super admin gère la plateforme (liste et création des restos, réglages d'un resto).
- `is_super_account()` dit si le compte est le compte technique, même sans session valide : l'app s'en sert pour renvoyer vers la connexion quand la session est finie.
- Il **ne voit aucune donnée des restos** : ni tâches, ni équipes, ni stock. Seul le mode assistance, à l'étape 16, le permettra.

### Garde-fous
- L'inscription ne peut jamais créer de super admin : les métadonnées sont ignorées.
- Aucun compte de l'app ne lit ni n'écrit les tables du super admin.
- Un super admin ne peut pas devenir membre d'un resto, et un membre de resto ne peut pas devenir super admin.

### Journal
- `super_journal` est en ajout seul : ni modification, ni suppression, ni vidage, même par la base.
- Le super admin le lit avec `super_journal_lire()`.

### Changer le code
- `super_code_changer(ancien, nouveau)` demande l'ancien code. Le nouveau fait 4 à 64 caractères.
- Le tableau de bord signale un code de moins de 6 caractères. Le journal garde seulement la longueur, jamais le code.

### Transition
- L'ancienne liste `admins_plateforme`, où se trouve le compte du responsable #hb, reste lue **jusqu'à la mise en service**.
- Elle sera vidée seulement après un essai réussi de l'entrée super admin, pour ne jamais bloquer le propriétaire dehors.

### Mise en service (sur ordre du propriétaire, jamais depuis l'app)
1. Créer le secret dans le coffre de Supabase (`super_gate_secret`) et dans Vercel (`SUPER_GATE_SECRET`, marqué « sensible »).
2. Créer le compte technique : `select public.super_compte_initialiser();`
3. Poser le code initial, une seule fois : `select public.super_code_initialiser('…');`
4. Essayer l'entrée Admin en vrai.
5. Ensuite seulement, vider l'ancienne liste : `delete from public.admins_plateforme;`

### Preuves
- `tests/super-admin.test.ts` : 22 tests SQL réels. Ils couvrent le code haché et posé une seule fois, le secret serveur, les blocages par appareil et pour tous, le mot de passe à usage unique, le ticket, la session enregistrée, l'expiration, la sortie, la plateforme sans les données des restos, l'inscription qui ne donne rien, les tables fermées à l'app, le journal immuable et la perte des droits plateforme pour le responsable #hb.
- `tests/no-secrets.test.ts` parcourt le dépôt et échoue si le code d'accès initial, une clé secrète, un jeton ou une clé privée y apparaît.

## Étape 12 — bouton « Admin » et entrée par code

**Aucune migration nouvelle** (seule `is_super_account()` a été ajoutée à celle de l'étape 11, toujours non appliquée). **À déployer et appliquer seulement sur demande.**

### Parcours
1. Sur `/super/entree` (voir « Indépendance » plus bas ; avant, un bouton sur `/connexion`), un champ « Code d'accès » (type mot de passe, sans saisie automatique).
2. Le code part vers **`POST /api/super/entree`** (route serveur). Le navigateur n'appelle **jamais** la base pour vérifier le code.
3. La route refuse tout ce qui ne vient pas du même site, tout code vide ou de plus de 64 caractères, et répond « Entrée indisponible » sans détail si `SUPER_GATE_SECRET` manque.
4. Elle appelle `super_entree(secret, code, empreinte)`. L'empreinte est `HMAC(secret, adresse IP)` : l'adresse n'est jamais gardée en clair.
5. Refus : « Code incorrect. Encore N essais. » ou « Trop d'essais. Réessaie dans N min. ».
6. Code bon : la route ouvre la session du compte technique avec le mot de passe à usage unique, puis l'enregistre avec le ticket (`super_session_ouvrir`). Si l'une des deux étapes échoue, tout est refermé et rien ne reste.
7. La page se recharge sur **`/super`**. Le mot de passe, le ticket et l'adresse interne du compte ne sortent jamais de la route.

### Espace `/super` (page minimale de l'étape 12, remplacée à l'étape 13 par le tableau de bord ci-dessous)
- Fin de session, nombre d'essais ratés depuis la dernière visite, alerte « code trop court » (moins de 6 caractères).
- Changement du code (ancien code demandé), 20 dernières lignes du journal en français, bouton **Sortir**.
- **Sortir** ferme la session dans la base (`super_sortie`), efface les cookies et revient à `/super/entree`.

### Sessions courtes
- Les cookies de session du super admin durent **8 h** (au lieu de 400 jours). De toute façon, la base coupe les pouvoirs à l'expiration.
- Le super admin est toujours renvoyé vers `/super` : il ne voit jamais l'app d'un resto, ni la barre d'onglets, ni l'écran « sans resto ». Un employé qui ouvre `/super` est renvoyé à l'accueil (et la base refuserait de toute façon).
- Le service worker ne garde **rien** de `/super` ni de `/api/*` sur l'appareil (téléphone partagé).

### Limites connues
- L'« appareil » est une adresse IP : un attaquant qui en change est arrêté par la limite globale (10 essais ratés en 1 h, entrée fermée pour tous). C'est le prix d'une entrée par code seul.
- Le code initial est court : le changer pour une phrase d'au moins 6 caractères dès la première connexion.

### Mise en service, dans l'ordre (sur ton « Applique et déploie »)
1. Essai de `super_compte_initialiser()` **dans une transaction annulée** sur la vraie base, pour vérifier que le compte technique est accepté par Supabase.
2. Migration `2026-12-15_super-admin.sql`.
3. Secret aléatoire créé dans le coffre de Supabase (`super_gate_secret`) **et** dans Vercel (`SUPER_GATE_SECRET`, « sensible »). Il n'est jamais écrit dans le dépôt ni affiché.
4. `super_compte_initialiser()`, puis `super_code_initialiser(...)` avec ton code.
5. Déploiement, puis **tu testes l'entrée Admin** sur le vrai site.
6. Seulement après, et sur ta confirmation : `delete from public.admins_plateforme;` (ton compte #hb reste responsable de #hb, sans droits plateforme).

### Preuves
- `tests/super-gate.test.ts` (13) : bon code, mauvais codes, blocage, secret manquant, autre site refusé, code mal formé, base en panne, ticket refusé, rien de secret dans la réponse, empreinte jamais l'adresse.
- `tests/sw.test.ts` : `/super` et `/api/*` jamais mis en cache, les pages de l'app oui.
- `tests/super-admin.test.ts` (23) : + `is_super_account()`.
- Navigateur (33 contrôles, Supabase simulé) : bouton, champ, essais restants, blocage, bon code, cookies courts, rechargement, redirections, changement de code, sortie, employé refusé, autre site refusé, aucune erreur JavaScript.
- Les anciens parcours navigateur (rôles, admin, stock) passent toujours.

## Étape 13 — tableau de bord et gestion des restos

Migration `supabase/migrations/2026-12-16_restos.sql` (aussi dans `schema.sql`). Rejouable. **Pas encore appliquée à la vraie base** : elle l'est sur ton « Applique et déploie ».

### Ce que le super admin peut faire
| Action | Effet | Réversible ? |
|---|---|---|
| **Créer** | resto + code d'invitation du premier responsable (30 jours, 1 personne) | oui (corbeille) |
| **Suspendre / Réactiver** | les membres ne voient plus rien et ne reçoivent plus de rappels | oui, sans perte |
| **Supprimer** | le resto va à la **corbeille** : même effet que suspendu, rien n'est effacé | oui : **Restaurer** |
| **Supprimer définitivement** | seulement depuis la corbeille, en **recopiant le nom exact** du resto | non |
| **Régler** | mêmes cartes que le responsable (identité, logo, couleurs, horaires, règles, catégories, stock, équipe) | oui |

- **#hb n'a plus de statut spécial** (voir « Indépendance ») : suspension, corbeille, restauration et purge fonctionnent comme pour tout resto, avec les mêmes confirmations.
- Aucune purge automatique : un resto reste à la corbeille jusqu'à ce que tu le supprimes toi-même (l'écran affiche « depuis N jours »).
- Une purge efface le resto et tout ce qui lui appartient (tâches, missions, stock, équipe, codes, réglages). **Les comptes des personnes restent** (elles n'ont simplement plus de resto). Les fichiers de logo du resto restent dans le stockage (sans gravité, ~quelques Ko).
- Une adresse (`/r/…`) est réservée à vie tant que le resto existe, corbeille comprise ; « super » devient une adresse réservée.

### Comment un resto « éteint » est coupé
- `resto_of()`, `role_of()` et `can_manage_resto()` exigent un resto **actif**. Comme toutes les règles d'accès et fonctions passent par elles, un membre d'un resto suspendu ou à la corbeille ne lit ni n'écrit plus rien, y compris un responsable.
- `push_tick_data` (tâches) et `push_missions` (missions) ne donnent plus rien pour ce resto : **plus aucun rappel**. Les codes d'invitation et la page d'installation (`brand_public`) ne marchent plus non plus.
- Le membre voit **« Ton resto est suspendu. »** (ou « n'est plus disponible » à la corbeille), avec « Réessayer », « Passer à un autre resto » s'il en a un, et « Me déconnecter ». Pas de barre d'onglets. (`resto_statut()`.)

### Journal
- Chaque action ci-dessus écrit une ligne (`resto_cree`, `resto_suspendu`, `resto_reactive`, `resto_supprime`, `resto_restaure`, `resto_purge`), avec le resto concerné.
- **Toute écriture du super admin dans un resto** (réglages, équipe, codes d'invitation) est tracée par un déclencheur : table, opération et **noms des colonnes touchées, jamais les valeurs**. Les écritures d'un responsable ordinaire ne passent pas par ce journal. Les fonctions `super_*` se journalisent elles-mêmes (pas de doublon).

### Écrans
- `/super` : alertes (essais ratés, code court), chiffres (restos actifs, suspendus, corbeille, membres), dernières actions.
- `/super/restos` : liste, création, actions avec **confirmation** (feuille du bas), corbeille.
- `/super/restos/[id]` : réglages d'un resto. `/super/securite` : session, changement de code, journal (100 dernières lignes).
- Barre commune : Accueil · Restos · Sécurité · Sortir.

### Preuves
- `tests/super-restos.test.ts` (20, vrai `schema.sql`) : tout est refusé aux visiteurs, employés, responsables, à l'ancien administrateur de la plateforme et à un compte super sans session valable ; liste = chiffres seulement ; suspension → plus de lecture ni d'écriture, plus de tâches ni missions pour le planificateur, codes d'invitation refusés, marque publique absente, `resto_statut`, réactivation sans perte ; #hb traité comme les autres (corbeille puis restauration sans rien perdre) ; corbeille, restauration, purge (refusée hors corbeille, mauvais nom, nom approximatif) ; la purge laisse #hb, les comptes et la trace ; journal complet, sans doublon, sans valeurs, et qui ne se modifie pas.
- Navigateur (Supabase simulé, 34 contrôles) : accueil, liste, confirmations (annuler n'envoie rien), suspendre/réactiver/corbeille/restaurer, purge bloquée sans le nom exact, création avec adresse déjà prise, code responsable, réglages d'un resto, écran « resto suspendu » côté membre. + les 34 contrôles de l'entrée Admin.

### Mise en service (sur ton « Applique et déploie »)
1. Migration `2026-12-16_restos.sql`.
2. Déploiement.
3. Rien d'autre : aucun secret nouveau.

## Indépendance — le côté admin n'a rien à voir avec un resto

Retour du propriétaire après l'étape 13 : l'espace super admin est **totalement indépendant** de #hb (ou de tout resto).

### Identité à part
- `SUPER_BRAND` (`src/lib/brand.ts`) : nom « Super admin », sigle « ADMIN », indigo. Jamais lue en base, jamais mémorisée sur le téléphone.
- Le proxy pose l'en-tête interne `x-hb-space: super` sur `/super…` (et **supprime** toute valeur envoyée par le navigateur : il ne peut pas être falsifié). Le layout racine s'en sert pour : titre d'onglet « Super admin », **aucun manifeste** (pas installable sous le nom d'un resto), icône neutre, `noindex`, couleurs propres, **pas** de script qui applique les couleurs du dernier resto du téléphone.
- Côté navigateur, `/super/layout.tsx` impose cette marque (`ForcedBrand`) : même avec la marque #hb en mémoire, rien du resto n'apparaît.
- La liste des restos montre pour chaque resto son propre sigle/couleur : c'est de la donnée, pas l'identité de l'espace.

### Entrée séparée
- `/super/entree` : page publique, sans lien depuis l'app (la connexion d'un resto n'a **plus** de bouton « Admin »). Même route serveur `/api/super/entree`, mêmes blocages.
- Sans session sur `/super…` ou session expirée, « Sortir » : retour à `/super/entree`, jamais à la connexion d'un resto.
- Un compte de resto connecté sur le même navigateur n'est pas touché : voir « Deux espaces, deux sessions » ci-dessous.
- Super admin déjà connecté sur `/super/entree` : renvoyé vers `/super`.

### #hb n'est plus spécial
- Migration `2026-12-17_super-independant.sql` : retire le déclencheur `restaurants_pas_hb` et les refus « resto par défaut » de `restaurants_etat`, `super_resto_supprimer` et `super_resto_purger`. `super_restos_list` ne renvoie plus `par_defaut`.
- Le drapeau `par_defaut` reste **interne** : il désigne seulement le resto qui reçoit l'inscription libre et la marque publique. S'il est suspendu ou à la corbeille, personne n'est rattaché à l'inscription et l'app retombe sur sa marque de secours (testé).
- Rien n'est effacé sans action explicite : mêmes confirmations pour tous, purge = nom exact recopié, uniquement depuis la corbeille.

### Ancienne porte fermée
- `delete from public.admins_plateforme;` a été exécuté (après test de l'entrée par code sur le vrai site). Le compte du responsable #hb reste **responsable de #hb** (tâches, équipe, stock intacts) mais n'a plus aucun droit plateforme : seul le super admin, avec une session valide, gère la plateforme.
- Retour arrière possible : réinsérer le `user_id` du compte dans `public.admins_plateforme`.
- `/admin/restos` (ancien écran) n'est donc plus utilisable par le responsable ; la gestion des restos se fait dans `/super/restos`.

### Mise en service (sur « Applique et déploie »)
1. Essai à blanc de `2026-12-17_super-independant.sql` en transaction annulée, puis application.
2. Déploiement. Aucun secret nouveau.

## Mise en page « poste de pilotage » et comptes (migration 2026-12-18)

### Mise en page
- Espace `/super` hors de la colonne « téléphone » des restos : `SuperShell` (`src/components/super/SuperShell.tsx`).
  - PC (≥ 1024 px) : barre latérale fixe (Tableau de bord, Restos, Comptes, Sécurité et journal), « Sortir » et thème en bas, contenu jusqu'à 1240 px.
  - Téléphone et tablette : en-tête compact + barre d'onglets en bas.
- Tous les écrans utilisent le même kit que le reste de l'app (`src/components/ui`), clair et sombre. Accent indigo propre à l'admin.
- Tableaux sur `md`+, cartes empilées en dessous : jamais de défilement horizontal.

### Tableau de bord
Alertes (essais ratés, code court), 8 chiffres (restos actifs/suspendus, membres, connectés 7 j, comptes, comptes suspendus, cases cochées 7 j et 30 j), activité par resto, dernières actions du journal. Les chiffres se masquent d'eux-mêmes tant que la migration n'est pas appliquée.

### Comptes (`/super/comptes`)
Liste de toutes les personnes (prénom, email, restos et rôles, dernière connexion, statut) avec recherche, filtre par resto et par état. Une feuille « Gérer » permet :
- changer le rôle dans un resto (responsable / employé) ;
- retirer ou réintégrer la personne d'un resto ;
- lui envoyer le mail de réinitialisation Supabase (le mot de passe n'est jamais visible) ;
- suspendre ou réactiver le compte (connexion bloquée, notifications et sessions coupées).
Le compte technique du super admin n'apparaît pas et n'est pas modifiable. Chaque action est au journal.

### Base de données
Migration `supabase/migrations/2026-12-18_super-comptes.sql` (aussi dans `schema.sql`) : `super_comptes_list`, `super_compte_role`, `super_compte_membre`, `super_compte_suspendre`, `super_compte_trace`, `super_stats`, `super_restos_stats`. Toutes commencent par `super_assert()`, sont fermées à `anon` et journalisées. Tests : `tests/super-comptes.test.ts`.
**Pas encore appliquée à la vraie base** : elle l'est sur « Applique et déploie » (essai à blanc d'abord). Sans elle, `/super/comptes` affiche une erreur et les chiffres du tableau de bord sont masqués.

### Pas encore fait
Suppression d'un compte (corbeille 30 jours), droits des employés, mode assistance, modèles, formules, annonces et support (étapes 15 à 21 du plan).

## Deux espaces, deux sessions (restos et super admin séparés)
L'app des restos et l'espace super admin (`/super…`, `/api/super…`) sont deux espaces totalement séparés, chacun avec **sa propre session** :
- cookie des restos : `sb-<projet>-auth-token` (400 jours) ; cookie du super admin : `sb-super-auth-token` (8 h). Le même navigateur peut être connecté aux deux en même temps.
- L'espace est déduit de l'adresse (`src/lib/space.ts`) : le navigateur (`src/lib/supabase.ts`), le proxy (`src/proxy.ts`) et les routes d'entrée / sortie n'utilisent que le cookie de leur espace.
- Plus aucune redirection d'un espace vers l'autre au rafraîchissement : `/super…` sans session super va à `/super/entree`, l'app des restos sans session de resto va à `/connexion`. Entrer ou sortir d'un espace ne touche jamais à l'autre session.
- Le compte technique du super admin est refusé dans l'app des restos (déconnecté localement), et un compte de resto n'a aucune session dans `/super`.
- Passer d'un espace à l'autre sans rechargement complet est impossible : `AppShell` recharge la page.
