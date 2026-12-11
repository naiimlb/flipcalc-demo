# Animations et écran de présentation

Principe : **une animation aide à comprendre ce qui se passe, jamais ne ralentit**. Rien ne bloque une touche ; on n'anime que `transform` et `opacity` (60 images/s même sur un vieil iPhone) ; aucune librairie ajoutée (CSS + un petit crochet FLIP de 30 lignes) ; une seule animation en boucle : les squelettes de chargement.

## Tout se règle au même endroit : `src/app/globals.css` (bloc « MOUVEMENT »)

| Variable | Rôle | Valeur |
|---|---|---|
| `--dur-press` / `--dur-fast` / `--dur-base` / `--dur-slow` | retour tactile / court / courant / feuilles et barre | 120 / 150 / 220 / 300 ms |
| `--ease-out`, `--ease-in`, `--ease-soft`, `--ease-pop` | courbes (arrivée, sortie, douce, léger « pop ») | |
| `--move-sm`, `--move-md`, `--sheet-move` | distances de glissement | 6 px, 14 px, 100 % |
| `--pop-from`, `--press-scale`, `--stagger` | départ du pop, échelle d'un bouton enfoncé, décalage entre cartes | 0,55 · 0,97 · 30 ms |
| `--splash-min`, `--splash-max`, `--splash-exit`, `--greet` | écran de présentation (mini / maxi / sortie) et « Bonjour Prénom » | 1100 · 2000 · 280 · 1800 ms |

**« Réduire les animations » (iPhone → Accessibilité → Mouvement)** : le même bloc est redéfini sans aucun déplacement (distances à 0, pas de zoom, pas de rebond), les durées passent à 80–120 ms (fondus très courts) et l'écran de présentation dure ~0,4 s (max 0,8 s).

## Écran de présentation
- Posé par le **serveur** dans le HTML (rose #FF1F6E plein écran) : visible dès le premier affichage, **aucun flash blanc** ; l'animation est en CSS pur. Logo #HB (zoom + fondu), trait qui se dessine, « HASHTAGBANGERS », « Ton service, sous contrôle. ».
- Il se ferme **dès que l'app est prête** (session vérifiée, données chargées pendant l'animation), pas avant `--splash-min`, **jamais après `--splash-max`**, ou **au toucher**. Sortie : fondu + glissement vers le haut, puis « Bonjour {prénom} » qui s'efface seul. Sécurité : si le JavaScript ne répondait pas, il se retire seul.
- **Seulement au vrai lancement** : un petit script lu avant l'affichage ne le montre que sur `/`, `/connexion`, `/inscription`, `/mot-de-passe-oublie`, une seule fois par session. **Ouvrir une notification** (`/taches/…`, `/bilan`…) saute l'écran. Réglage : **Réglages → Ouverture de l'app → Afficher l'écran de présentation** (par appareil).
- iPhone : écrans de lancement roses (`public/splash/*.png`, 13 modèles, générés par `node scripts/generate-splash.mjs`) + `background_color` rose du manifest.

## Où sont les animations
- **Pages** : fondu + léger glissement à chaque changement (`page-enter` ; formulaires un peu plus bas ; calculette en fondu seul pour ne pas faire sauter sa barre de totaux). **Barre du bas** : l'indicateur glisse d'un onglet à l'autre.
- **Tâche cochée** (`TaskRow`) : la case se remplit avec un petit pop, le titre se barre progressivement (seul le trait de 2 px est animé, via `background-size`), la carte se grise en douceur, la barre « x/y faites » glisse. Si l'enregistrement échoue vraiment, la case revient en arrière avec un voile clair. La pastille « en retard » pulse 2 fois quand le nombre change.
- **Listes** : cartes qui apparaissent avec un très léger décalage (8 premières), et qui **glissent** à leur place quand une carte est ajoutée, retirée (sortie en fondu) ou déplacée (`useFlip`, sans saut de mise en page).
- **Feuilles** (`Sheet` : transmission, report, refus, correction du planning) : glissent depuis le bas sur un fond qui s'assombrit ; se ferment d'un glissement vers le bas, d'un toucher sur le fond, d'Échap ou de « Annuler ». Le formulaire de tâche arrive en glissant du bas (page).
- **Bannières** : entrée/sortie douces, le fond laisse passer les touches, disparition seule en 4,5 s ; en bas (en haut sur la calculette).
- **Calculette** : les montants **défilent** chiffre par chiffre, la ligne modifiée est brièvement surlignée en rose.
- **Chargement** : squelettes de cartes grises qui pulsent (plus de roue ni de points qui rebondissent).
- **Boutons** : réduction à 0,97 à l'appui, y compris « + ».

Tests : `tests/motion.test.ts` (règles, durées, mouvement réduit, écrans de lancement, décision d'affichage de l'écran).
