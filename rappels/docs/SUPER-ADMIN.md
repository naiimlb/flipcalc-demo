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

### Mise en service (étape 12, sur ordre du propriétaire, jamais depuis l'app)
1. Créer le secret dans le coffre de Supabase (`super_gate_secret`) et dans Vercel (`SUPER_GATE_SECRET`, marqué « sensible »).
2. Créer le compte technique : `select public.super_compte_initialiser();`
3. Poser le code initial, une seule fois : `select public.super_code_initialiser('…');`
4. Essayer l'entrée Admin en vrai.
5. Ensuite seulement, vider l'ancienne liste : `delete from public.admins_plateforme;`

### Preuves
- `tests/super-admin.test.ts` : 22 tests SQL réels. Ils couvrent le code haché et posé une seule fois, le secret serveur, les blocages par appareil et pour tous, le mot de passe à usage unique, le ticket, la session enregistrée, l'expiration, la sortie, la plateforme sans les données des restos, l'inscription qui ne donne rien, les tables fermées à l'app, le journal immuable et la perte des droits plateforme pour le responsable #hb.
- `tests/no-secrets.test.ts` parcourt le dépôt et échoue si le code d'accès initial, une clé secrète, un jeton ou une clé privée y apparaît.
