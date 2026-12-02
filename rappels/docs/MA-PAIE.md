# Ma paie

Chaque personne (caissier **et** responsable) note ses **heures**, ses **livraisons** et ses **avances** ; l'app calcule ce qu'elle a gagné par jour et ce qu'elle touchera à la fin du mois. **Estimation indicative, pas une fiche de paie** : cotisations, majorations et heures supplémentaires ne sont pas calculées.

SQL : `supabase/schema.sql` (section « MA PAIE ») et migration prête à coller : `supabase/migrations/2026-12-06_ma-paie.sql`.

## Où
- Onglet **Paie** (barre du bas, 5 onglets au plus). Le responsable a le même onglet, avec **sa propre** paie : aucun écran de gestion de paie, aucun droit en plus.
- **Réglages → Ma paie** : « Mon taux horaire (€/h) » et « Prime par livraison (€) » (1,00 € par défaut). Changer ces montants ne recalcule **jamais** les jours déjà saisis : le taux et la prime appliqués sont enregistrés sur chaque saisie. (Dans la modification d'une saisie, on peut choisir d'utiliser le taux actuel.)
- Barre du bas : le caissier a Aujourd'hui · Caisse · Planning · Paie · Réglages (**Semaine** s'ouvre depuis Planning). Le responsable a Accueil · **Gestion** (suivi du service, tâches, planning équipe, son planning, sa semaine, mode test) · Caisse · Paie · Réglages. *Choix : Paie est utilisée tous les jours, Semaine et les écrans de gestion beaucoup moins : on regroupe ces derniers, et Paie reste à un toucher.*

## Saisie d'une journée
Date (aujourd'hui), début, fin, pause non payée (min), livraisons, note. Heures **proposées d'après ton planning du jour** (Jour : 11h → relève ; Soir : relève → 02h), modifiables. Si la fin est avant le début (18h30 → 02h00), elle tombe le **lendemain** et la journée reste celle du début. La durée est calculée avec le **vrai fuseau Europe/Paris** (22h → 4h = 5 h la nuit du passage à l'heure d'été, 7 h à l'heure d'hiver). **Plus de 16 h d'un coup : refusé** (aussi par la base). Plusieurs saisies le même jour possibles ; un chevauchement est signalé (sans bloquer). Chaque saisie affiche durée, gain des heures, prime et total du jour ; modifiable et supprimable (confirmation).

## Calculs (zéro approximation)
Tout en **centimes** (entiers) et en **minutes**. Gain d'une saisie = minutes payées × taux ÷ 60, **arrondi une seule fois par saisie** (au centime le plus proche). Prime = livraisons × prime appliquée. Jour = gain des heures + prime. **Reste à toucher = somme des jours − somme des avances** du mois civil (rouge, avec un texte « Avances supérieures à ton gain du mois » si négatif). Tests : `tests/pay.test.ts`.

## Confidentialité
Trois tables **strictement personnelles** (`pay_settings`, `pay_shifts`, `pay_advances`) : RLS `user_id = auth.uid()` **sans aucune exception** pour le responsable (aucune policy ne parle de `is_manager()`), droits en écriture limités (le propriétaire ne se change jamais), rien pour `anon`. Ces données ne sont lues ni par le suivi du service, ni par le planning de l'équipe, ni par le mode Test (son nettoyage n'y touche pas), ni par le journal d'anomalies ; l'app ne les garde pas sur le téléphone et n'écrit jamais leurs montants dans une erreur copiable. Tests sur le vrai schéma : `tests/ma-paie.test.ts` (le responsable ne lit/modifie pas la paie d'un caissier, un caissier ne lit ni celle du responsable ni celle d'un autre).
