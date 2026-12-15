# Module Courses

Listes d'achats par magasin, mode magasin pour faire les courses sans rien oublier, compte rendu au responsable.
Pas de commande en ligne ni de connexion aux fournisseurs. Chaque resto ne voit que ses propres courses.

## Étape 1 : permissions et module (faite)

- **Option du resto** : `restaurants.courses_actif` (éteinte par défaut). Elle s'allume dans Administration (carte « Courses »),
  ou depuis `/super/restos/[id]`. Éteinte, rien n'apparaît dans l'app et la base refuse tout.
- **Accès** : le responsable a tout. Un employé n'a accès que si son responsable lui a donné l'interrupteur « Accès à Courses »
  (`/membres`, `membres.courses_acces`). Ni l'employé ni un responsable d'un autre resto ne peuvent le modifier :
  il n'existe aucune écriture directe sur `membres`, seulement `courses_acces_definir` (réservée au responsable de CE resto).
- **Fonctions** : `courses_on(resto)`, `courses_peut()`, `courses_info()` (ce que lit l'app), `courses_acces_liste()` (responsable),
  `courses_acces_definir(user, bool)`, `resto_set_courses(resto, bool)`.
- **Journal** : `courses_journal`, en ajout seul (un déclencheur refuse modification, suppression et vidage), lisible par le responsable
  de son resto seulement. Écrit par `courses_log`, fonction interne sans droit pour l'app.
- **Menu** : entrée « Courses » (raccourci `g` puis `o`) et carte sur l'accueil, visibles seulement si le module est ouvert à la personne.
- Migration : `supabase/migrations/2026-12-19_courses.sql` (recopiée dans `schema.sql`), rejouable.
- Tests : `tests/courses.test.ts` (base réelle PGlite), `tests/courses-nav.test.ts`.

## Étape 2 : magasins (faite)

- **Table** `courses_magasins` (nom 1 à 40 caractères, unique sans tenir compte de la casse parmi les magasins actifs, ordre, rayons, fournisseur
  du stock lié, archivé). 20 magasins actifs au plus par resto.
- **Départ** : Salamarket, Inter resto, Metro, Candy Market sont créés quand on **allume** le module (`resto_set_courses` → `courses_magasins_semer`).
  Éteindre puis rallumer ne duplique rien, même si un magasin a été renommé ou archivé.
- **Lecture** : responsable ou employé autorisé, dans son resto seulement. **Écriture** : responsable seulement, par `courses_magasin_creer`,
  `courses_magasin_modifier` (renommer, fournisseur, archiver / restaurer), `courses_magasin_ordonner`. Aucune écriture directe sur la table.
  Un fournisseur d'un autre resto est refusé. Tout est au journal.
- **Écrans** : `/courses` (une carte par magasin), `/courses/magasins` (responsable : ajouter, renommer, monter / descendre, lier un fournisseur,
  archiver avec confirmation, restaurer).
- Migration : `supabase/migrations/2026-12-20_courses-magasins.sql`. Tests : `tests/courses-magasins.test.ts`, `tests/courses-lib.test.ts`.

## Étapes suivantes (plan validé)

3. Listes de courses (ajout rapide, rayons, favoris, propositions depuis le stock).
4. Mode magasin (gros boutons, hors ligne, écran allumé).
5. Fin des courses et compte rendu au responsable.
6. Finitions et journal consultable.
