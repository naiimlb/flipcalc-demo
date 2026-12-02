# Tâches « Dans la journée » et Missions

Le responsable pilote tout. Le caissier reçoit selon son planning (Jour / Soir / Repos) et ne crée ni ne modifie rien.

## Deux sections (Gestion → Tâches et missions)

| | **Tâches** | **Missions** |
|---|---|---|
| Sert à | ce qu'il y a à faire, à cocher | une routine quotidienne, un simple rappel |
| Case, statut, « Fait » | oui | **non** |
| Relance après 5 min | oui | **non** |
| Bilan de fin de service, suivi par caissier | oui | **non** |
| Rappels | une fois, ou toutes les X min, fin et nombre max facultatifs | horaires fixes, ou toutes les X min de … à … |

## Tâches : heure précise ou « Dans la journée »
- **Heure précise** : comme avant.
- **Dans la journée** : pas d'heure. La tâche s'affiche après celles qui ont une heure (groupe « Dans la journée »), n'est jamais « en retard », et compte dans le bilan de l'équipe du caissier. Les rappels démarrent au **début de service du caissier** (11h pour le Jour, la relève pour le Soir) ou à l'heure que tu choisis.
- **Fréquence** (par tâche) : une seule fois, toutes les 15 / 30 / 45 / 60 min ou personnalisée ; **heure de fin facultative** (sans elle : jusqu'à la fin de l'équipe) ; **nombre maximum de rappels facultatif**. Les rappels s'arrêtent dès que la tâche est faite, refusée, prise par un collègue ou transmise (inchangé).

## Missions
Titre, consignes (300 caractères), jours, équipe (Jour / Soir / Les deux), et la programmation :
- **horaires fixes** (jusqu'à 12) : 12h00, 15h00, 20h00… ;
- ou **toutes les X minutes** de … à … (la fin peut passer minuit).

Règles : jamais pour un caissier en repos ou sans planning, jamais **en dehors de son service** (Jour : jusqu'à la relève ; Soir : de la relève à 2h), un rappel de 00h30 appartient à la journée de la veille, et **un rappel ne part qu'une fois** (verrou `mission_sends`, y compris si le planificateur passe deux fois).
La notification ouvre une page avec le titre, les consignes et un seul bouton **OK** : rien n'est enregistré.
Dans « Aujourd'hui », le caissier voit « Mes missions du jour » : lecture seule, avec les horaires et le prochain rappel. Pause, duplication, modification et suppression : depuis la liste ou le formulaire.

## Droits (côté base, pas seulement les boutons)
- Tâches et missions : `insert / update / delete` réservés au responsable par les policies RLS (`is_manager()`), y compris par un appel direct à l'API.
- Lecture d'une mission : le responsable lit tout ; un caissier ne lit que les missions de **son équipe d'après son planning** (jamais celles d'un mode test). Un caissier en repos permanent n'en lit aucune.
- `mission_sends` (verrou) : aucune policy, illisible et inécrivable par les utilisateurs ; seules les fonctions `push_*` protégées par le secret du planificateur y touchent.
- Routes serveur du mode test : le rôle est vérifié dans la route **et** dans la base.

## Mettre en service
1. Coller `supabase/migrations/2026-12-07_taches-et-missions.sql` dans Supabase (SQL Editor) → *Run*. Rejouable, ne supprime aucune donnée (seul ménage : les verrous techniques de plus de 4 jours).
2. Déployer l'app. Fermer et rouvrir l'application sur chaque téléphone.
3. Optionnel : `supabase/migrations/2026-12-07_missions-reperer-OPTIONNEL.sql` liste les tâches qui ressemblent à des missions et propose (sans rien faire tout seul) de les convertir.

## Mode test (réservé au responsable)
Section « Missions 🔔 » : envoyer un rappel de mission de test (vers tes appareils ou le compte de test), simuler « toutes les 30 min » en accéléré, et « Vérifier : aucune case, relance ni bilan ». Le test n°14 de « Lancer tous les tests » fait tourner le vrai planificateur et vérifie : un rappel par créneau, aucun créneau de tâche réservé, aucune relance, aucun bilan, repos / planning vide / mauvaise équipe / hors service / pause = rien, 00h30 = journée de la veille. Aucune mission ni tâche d'exemple n'est jamais créée.
