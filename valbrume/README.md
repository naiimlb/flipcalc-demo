# Val-Brume

Jeu d'aventure 3D en français, pensé pour l'iPhone en paysage. On débarque dans une vallée côtière pour percer le secret de son grand-père, Émile Varenne.

## Jouer

Le jeu est un site statique : aucun build, aucune dépendance à installer.

```bash
cd valbrume && python3 -m http.server 8000   # puis http://localhost:8000
```

Sur iPhone : ouvrir la page dans Safari. Si la rotation est verrouillée, le jeu se tourne tout seul : il suffit de tenir le téléphone à l'horizontale. « Partager → Sur l'écran d'accueil » permet de jouer en plein écran.

| Action | Tactile | Clavier / souris |
|---|---|---|
| Marcher, trotter | pouce gauche (pousser à fond pour trotter) | ZQSD, WASD ou flèches |
| Regarder | pouce droit | glisser la souris |
| Courir | bouton coureur | Maj |
| Parler, ramasser, agir | bouton doré | E ou Espace |
| Carte, sac, pause | mini-carte, sac, menu | M, I, Échap |

## Contenu

- 9 missions d'histoire : retrouvailles, cueillette, épaves, pistage de la chienne Brume, coupe de bois, course contre la montre, énigme du phare, stèles de Montaigle, trésor.
- Expérience, niveaux et rangs ; chaque niveau améliore vitesse et endurance et rapporte de l'argent.
- Argent en euros fictifs, gagné en mission, en livraison, à la pêche, à la coupe, à la cueillette ou au détecteur de métaux. Il se dépense chez Mado en équipement.
- 10 habitants, une chienne qui suit le joueur, chèvres, poules, mouettes.
- Cycle jour/nuit, lampes, phare, sauvegarde automatique dans le navigateur (`localStorage`).

## Organisation

| Fichier | Rôle |
|---|---|
| `js/main.js` | boucle, joueur, caméra, commandes, panneaux, sauvegarde |
| `js/missions.js` | personnages, dialogues, missions, objets, prix, livraisons |
| `js/ui.js` | affichage, dialogues, mini-jeux, écran tourné |
| `js/world.js` | village, végétation, collisions, herbe |
| `js/terrain.js` | relief, ciel, eau, montagnes |
| `js/chars.js` | avatars, animations, animaux |
| `js/props.js`, `js/audio.js`, `js/util.js` | objets, son synthétisé, outils |

Pour ajouter une mission, compléter le tableau `MISSIONS` de `js/missions.js` (étapes `talk`, `collect`, `tracks`, `chop`, `use`, `seq`, `dig`).

La résolution baisse d'elle-même si le téléphone peine.

## Crédits et licences

- Personnages, animaux et animations : [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT.
- Ruines, falaises, rochers, fougères, bois mort et textures : [Poly Haven](https://polyhaven.com), CC0. Pierre de taille : [ambientCG](https://ambientcg.com), CC0.
- Arbres générés avec [ez-tree](https://github.com/dgreenheck/ez-tree) de Daniel Greenheck, MIT.
- Moteur 3D et normales de l'eau : [three.js](https://threejs.org), MIT (`lib/THREE-LICENSE`).
- Polices Barlow Semi Condensed et Marcellus, SIL Open Font License.
