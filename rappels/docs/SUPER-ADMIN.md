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
1. Sur `/connexion`, le bouton **Admin** ouvre un champ « Code d'accès » (type mot de passe, sans saisie automatique).
2. Le code part vers **`POST /api/super/entree`** (route serveur). Le navigateur n'appelle **jamais** la base pour vérifier le code.
3. La route refuse tout ce qui ne vient pas du même site, tout code vide ou de plus de 64 caractères, et répond « Entrée indisponible » sans détail si `SUPER_GATE_SECRET` manque.
4. Elle appelle `super_entree(secret, code, empreinte)`. L'empreinte est `HMAC(secret, adresse IP)` : l'adresse n'est jamais gardée en clair.
5. Refus : « Code incorrect. Encore N essais. » ou « Trop d'essais. Réessaie dans N min. ».
6. Code bon : la route ouvre la session du compte technique avec le mot de passe à usage unique, puis l'enregistre avec le ticket (`super_session_ouvrir`). Si l'une des deux étapes échoue, tout est refermé et rien ne reste.
7. La page se recharge sur **`/super`**. Le mot de passe, le ticket et l'adresse interne du compte ne sortent jamais de la route.

### Espace `/super` (minimal, le tableau de bord complet arrive à l'étape 13)
- Fin de session, nombre d'essais ratés depuis la dernière visite, alerte « code trop court » (moins de 6 caractères).
- Changement du code (ancien code demandé), 20 dernières lignes du journal en français, bouton **Sortir**.
- **Sortir** ferme la session dans la base (`super_sortie`), efface les cookies et revient à `/connexion`.

### Sessions courtes
- Les cookies de session du super admin durent **8 h** (au lieu de 400 jours) : un cookie compagnon `hb-super` le dit au proxy et au navigateur. De toute façon, la base coupe les pouvoirs à l'expiration.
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
