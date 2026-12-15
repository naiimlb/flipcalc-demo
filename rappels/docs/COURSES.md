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

## Étape 3 : listes de courses (faite)

- **Tables** `courses_articles` (catalogue du resto : unité, magasin et rayon habituels, favori) et `courses_lignes` (la liste ; liste active = `cloture_le is null`).
  Responsable **et** employé autorisé ajoutent, modifient, déplacent, suppriment (`courses_ligne_*`, `courses_favori`) ; aucune écriture directe.
- Un même produit (même nom, même unité) déjà à acheter dans le magasin : **les quantités s'additionnent**. 500 produits actifs et 1000 articles au plus par resto.
- **Propositions** : `courses_propositions(magasin)` liste les produits du stock sous la cible, du fournisseur lié au magasin, pas déjà dans la liste ;
  rien n'est ajouté sans appui (`courses_propositions_ajouter`). L'employé n'a pas besoin d'accès au module Stock.
- **Écran** `/courses/[magasin]` : ajout rapide avec suggestions, favoris (un toucher), produits classés par rayon, feuille de modification
  (quantité, unité, rayon, note, favori, déplacer vers un autre magasin, supprimer avec confirmation). Deux colonnes sur grand écran.
- Migration : `2026-12-21_courses-listes.sql`. Tests : `tests/courses-listes.test.ts`, `tests/courses-lib.test.ts`.

## Étape 4 : mode magasin (faite)

- **Écran** `/courses/[magasin]/magasin` : un seul grand bouton « Acheté » par produit ; « … » ouvre les autres choix (acheté en partie, introuvable,
  en rupture, trop cher avec le prix vu, « j'ai pris autre chose ») ; oubli ajouté en haut ; signalés et achetés en dessous, annulables d'un appui.
  Écran maintenu allumé quand le téléphone le permet (Wake Lock), sinon un message simple.
- **Hors ligne** (`src/lib/courses-offline.ts`) : la liste est copiée sur le téléphone et chaque geste entre dans une **file d'actions** gardée sur le
  téléphone (par personne et par magasin). L'affichage = copie + gestes en attente, donc immédiat. Envoi par lots de 50 au retour du réseau, de
  l'application ou toutes les 15 s ; au premier échec on s'arrête, rien n'est perdu ni réordonné.
- **Base** : `courses_appliquer(actions)` applique un lot (200 au plus). Chaque action a un identifiant (`courses_actions`) : renvoyée, elle n'est
  appliquée qu'une fois ; une action sur un produit absent, supprimé ou d'un autre resto est ignorée sans casser le lot ; dernier geste gagne.
- Migration : `2026-12-22_courses-magasin.sql`. Tests : `tests/courses-magasin.test.ts`, `tests/courses-offline.test.ts`.
- À savoir : pour rouvrir l'écran **sans réseau**, la page doit avoir été ouverte au moins une fois avec du réseau (le service worker la garde).

## Étape 5 : fin des courses et compte rendu (faite)

- **« Terminer les courses »** : envoie d'abord les gestes en attente, demande confirmation s'il reste des produits, puis `courses_terminer`
  (clé unique par bouton : un renvoi ne crée jamais deux comptes rendus). Le rapport est **figé** (`courses_sorties.rapport`) : acheté, manquant
  (introuvable, rupture, trop cher, partiel avec le reste, pas fait), remplacements.
- Les produits achetés **quittent la liste** ; les autres y restent, marqués **« reporté »** (un partiel garde seulement le reste à acheter).
- **Notification** au(x) responsable(s) (sauf celui qui termine, selon leur réglage de notifications) : `push_outbox` type `courses`,
  texte « 🛒 Max a terminé les courses », ouvre `/courses/comptes-rendus`.
- **Écrans** `/courses/comptes-rendus` (pastille « à traiter ») et `/courses/comptes-rendus/[id]` : manquants, achetés, **Partager le résumé**
  (partage du téléphone, sinon WhatsApp) et Copier ; le responsable décide ligne par ligne : **racheter ailleurs** (déplacé dans l'autre magasin),
  **reporter**, **supprimer** (`courses_decider`) ; l'employé voit la décision. Une sortie suivante du même magasin reprend les manquants (jamais comptés deux fois).
- Migration : `2026-12-23_courses-rapport.sql`. Tests : `tests/courses-rapport.test.ts`, `tests/push-tick.test.ts`.

## Étape 6 : finitions (faite)

- **Rayons par magasin** (responsable) : `/courses/magasins` › « Rayons de … » : ordre du parcours, ajout, retrait (1 à 20 rayons) ; la liste et le mode magasin le suivent.
- **Journal** `/courses/journal` (responsable) : qui a ajouté, acheté, modifié, décidé (`courses_journal_lire`, prénoms inclus, 100 dernières actions).
- Migration : `2026-12-24_courses-finitions.sql`. Tests : `tests/courses-finitions.test.ts`.

## Phase 2 (faite)

- **Saisie rapide** : bouton micro (dictée en français, `SpeechRecognition`, détecté : absent là où le téléphone ne sait pas dicter) à côté du champ « Produit » et de « Ajouter un oubli ».
  « deux kilos de tomates » → quantité 2, unité kg, nom Tomates (`parseDictee`, logique pure testée). Les favoris et les suggestions de la phase 1 restent.
- **Photos** : photo d'un produit (feuille « Modifier le produit »), vue dans le mode magasin (icône appareil photo, aperçu dans « Autres choix »).
  Bucket **privé** `courses-photos`, un dossier par resto : `{resto}/photos/…` (tout membre ayant accès à Courses) et `{resto}/tickets/…`
  (dépôt par les membres autorisés, **lecture réservée au responsable**). Photo réduite sur le téléphone (1280 px, JPEG), 2 Mo au plus. Aperçus par adresses temporaires (1 h).
  La base vérifie le chemin (`courses_ligne_photo`, `courses_sortie_ticket`).
- **Prix payé** : en mode magasin, bouton « Prix » sur un produit acheté (action `prix`, rejouable hors ligne). Les prix sont dans une table **à part**
  (`courses_prix`, aucun droit pour l'app) : un employé les saisit mais ne les relit **jamais**. À « Terminer », le total est figé dans `courses_sorties_prive`
  (lisible par le responsable seulement) et les prix des lignes sont libérés. **Ticket de caisse** : photo ajoutée par celui qui a fait les courses ou le responsable.
- **Stock** : sur le compte rendu, le responsable voit ce qui a été acheté et existe dans le stock (produit lié, sinon même nom ; produits remplacés exclus ;
  **même unité seulement**) et choisit « Ajouter au stock » ou « Laisser le stock » — une seule fois par sortie (`courses_stock_propositions`, `courses_stock_appliquer`).
- **Dépenses** `/courses/depenses` (responsable) : total par mois (6 mois), par magasin pour le mois choisi, liste des sorties avec lien vers le ticket.
- Migration : `2026-12-25_courses-phase2.sql` (recrée `courses_appliquer` et `courses_terminer` avec la **même signature**). Tests : `tests/courses-phase2.test.ts`, `tests/courses-lib.test.ts`, `tests/courses-offline.test.ts`.
- À savoir : les règles du stockage (bucket et politiques) ne sont pas testables dans PGlite (pas de schéma `storage`) : elles sont à vérifier sur la vraie base après application (photo ajoutée par un employé, ticket illisible pour lui).

## Ergonomie : un seul écran « Courses » (refonte)

Objectif : un nouvel employé fait les courses sans explication, et l'écran reste fluide (même hors ligne, même à deux sur la même liste).

- **Une page** (`/courses`, composant `Ecran.tsx`) avec deux états qui partagent les mêmes données, donc sans rechargement :
  *Préparer* (champ d'ajout fixe en haut, produits récents et favoris en pastilles, quantité − / + sur la ligne, gros bouton « Commencer les courses (n) ») puis
  *En courses* (rond ✓ de 56 px = 1 toucher, « Pas trouvé » à côté, « Terminer 7 sur 20 » en bas, progression, écran gardé allumé là où le téléphone le permet).
  `/courses/<magasin>` et `/courses/<magasin>/magasin` restent valables (même écran, sur ce magasin / déjà en courses).
- **Magasin du jour** : le dernier utilisé par la personne sur ce téléphone, sinon le magasin avec le plus de produits à acheter ; pastilles « Salamarket · 12 » pour en changer. Rien à configurer.
- **Pas trouvé** : 3 gros choix (Introuvable, En rupture, Autre prix) ; « Autre cas… » garde « j'en ai pris une partie » et « j'ai pris autre chose ». Statuts de la base inchangés (« Autre prix » = `trop_cher`).
- **Annuler au lieu de confirmer** : bandeau « Annuler » 6 s après chaque geste (acheté, pas trouvé, ajout, suppression). La suppression part après le délai (rien n'est perdu si on annule).
- **Modifier un produit** : pas de bouton « Enregistrer » (sauvegarde à chaque changement, y compris hors ligne).
- **Fin des courses** : « Terminer » ouvre le résumé calculé sur le téléphone ; « Envoyer au responsable » ouvre le partage WhatsApp / SMS (texte déjà prêt) et fige le résumé (notification dans l'app). Hors ligne : « Enregistré », envoyé une seule fois au retour du réseau (clé unique). Les prix payés se saisissent à la fin, en option (bloc replié).
- **Responsable** : menu « … » (résumés avec pastille « à traiter », dépenses, journal, magasins). L'employé délégué ne voit que la liste et les courses.
- **Aide en contexte** : une phrase sous le champ et une en courses, qui disparaissent après la première réussite ; états vides avec un seul bouton.
- **Glissements** (en plus des boutons, jamais seuls) : droite = acheté, gauche = « Pas trouvé » (mouvement franc et horizontal seulement).
- **Données** (`src/lib/courses-store.ts`) : une copie locale (par personne et par resto) de tous les magasins et produits, affichée tout de suite ; chaque geste est appliqué sur place et part dans une file envoyée en arrière-plan (pas de rechargement complet après chaque geste, donc plus de clignotement) ; mise à jour toutes les 20 s écran visible, au retour sur l'app et au retour du réseau (on voit ce que l'autre vient de cocher). Ouvrir Courses sans réseau et sans copie dit « Pas de réseau » (et non plus « non ouvert à ton compte »).
- **Migration** : `2026-12-26_courses-fluide.sql` recrée `courses_appliquer(jsonb)` avec la **même signature** pour accepter les actions `modifie` et `supprime` et la source d'un ajout. Aucune table, colonne ni donnée touchée. Tests : `tests/courses-fluide.test.ts` (PGlite), `tests/courses-store.test.ts`.
- **Mesures** (script hors dépôt, téléphone 390 px, processeur ralenti ×4, réseau 120 ms) : voir le tableau avant / après dans le compte rendu de la refonte.

## Ordre d'application des migrations

`2026-12-19_courses` (déjà en base) → `2026-12-20_courses-magasins` → `2026-12-21_courses-listes` → `2026-12-22_courses-magasin` → `2026-12-23_courses-rapport` → `2026-12-24_courses-finitions` → `2026-12-25_courses-phase2` → `2026-12-26_courses-fluide`.
Chacune est rejouable ; essai à blanc en transaction annulée avant application.
