# Design de l'app

Outil de travail sobre : sombre par défaut, clair en option, du téléphone au PC. Tout est défini **une seule fois** dans
`src/app/globals.css` (jetons) et `src/components/ui/` (composants). Un écran n'invente ni couleur, ni taille, ni rayon.

## Principes
- **Un resto ne personnalise que son nom, son logo et sa couleur d'accent.** Les neutres (fonds, bordures, textes) viennent du thème.
  L'accent n'est utilisé qu'avec parcimonie : bouton principal, onglet actif, focus, barre de progression.
- **Aucun emoji dans l'interface** (icônes Lucide). Les textes de notification push gardent les leurs (liste dans `tests/no-emoji-ui.test.ts`).
- **Pas de gras 800, pas de majuscules forcées, pas de pilules** (sauf puces d'état), pas de dégradés, pas d'ombres (sauf fenêtres et menus flottants).
- **Textes d'interface en français, courts.** Cibles tactiles ≥ 44 px (36 px sur grand écran à souris).

## Thème
- `dark` (défaut), `light`, `system`. Réglage par appareil (`localStorage`, clé `hb-theme`), appliqué avant le premier affichage
  par `THEME_GATE_SCRIPT` (`src/lib/theme.ts`) : pas de flash. Hook `useTheme` (`src/lib/use-theme.ts`) ; choix dans Réglages › Apparence.
- Pour changer le défaut : `DEFAULT_THEME_PREF` dans `src/lib/theme.ts` (seul endroit).

## Jetons (classes Tailwind : `bg-surface`, `text-muted`, `border-hairline`…)
| Jeton | Sombre | Clair |
|---|---|---|
| `bg` fond de page | #101113 | #f7f7f8 |
| `surface` cartes, panneaux | #16181b | #ffffff |
| `surface-2` survol, champs | #1c1f23 | #f1f2f4 |
| `hairline` / `hairline-strong` | #262a2f / #353a41 | #e4e5e9 / #cfd1d7 |
| `fg` texte | #ececee | #14151a |
| `muted` / `subtle` (≥ 4,5:1) | #a3a7ae / #8c9199 | #5a5e66 / #6b6f78 |
| `danger` / `warn` / `ok` | #ef5b60 / #e8a33d / #45b684 | #c8272d / #9a5b00 / #17754a |
| `accent`, `on-accent`, `accent-ink`, `accent-soft` | du resto | du resto |

États (rupture, retard, ok) : texte coloré + fond teinté (`bg-danger/10`…), jamais de gros aplat.
L'accent du resto est calculé par `src/lib/brand.ts` (`deriveAccent`) : `accent` (fond de bouton), `on-accent` (texte dessus, contraste ≥ 4,5:1),
`accent-ink` (petit texte lisible dans le thème courant). `accent-soft` est dérivé en CSS (`color-mix`), donc juste dans les deux thèmes.

## Typographie
Police Inter (`next/font`), graisses 400 / 500 / 600. Échelle (classes) : `text-display` 28/34, `text-title` 22/28, `text-heading` 17/24,
`text-body` 15/22 (16 px dans les champs : pas de zoom iOS), `text-small` 13/18, `text-caption` 12/16, `text-stat` 30/36.
Chiffres alignés : `.tnum`.

## Formes
Rayons : `rounded-control` 6 px (boutons, champs), `rounded-card` 8 px, `rounded-dialog` 12 px. Bordures 1 px. Espacements : échelle de 4 px.
Hauteur d'un contrôle : `min-h-control` (`--control-h`). Icônes : Lucide, trait 1,5 px, via `Icon`.

## Composants (`src/components/ui/`)
`Button` / `ButtonLink` / `IconButton` / `IconLink` / `buttonClass` (primary, secondary, ghost, danger), `Field` / `Input` / `Select` / `Textarea` / `inputClass`,
`Card` / `CardHeader`, `Stat`, `Badge`, `Alert`, `EmptyState`, `PageHeader` / `SectionTitle`, `Progress`, `CategoryIcon`, `Icon`,
`Chip` / `ChoiceRow` / `CheckRow` / `FormBlock` / `BackLink`. Hors dossier : `Sheet` (feuille du bas < 768 px, fenêtre centrée au-delà),
`stock/Confirm` (confirmation, `danger`), `Switch`, `Skeleton`, `Toast` + `NotificationCard`, `RollingNumber`.

## Mise en page
Un seul `AppShell`, trois rendus : **téléphone** (< 768 px) barre d'onglets en bas ; **tablette** (≥ 768) rail latéral ; **PC** (≥ 1024) barre latérale fixe
+ barre du haut avec recherche (`Ctrl/⌘ K`) et raccourcis (`?`). Les pages larges sont listées dans `WIDE_PREFIX` (`AppShell.tsx`) ; les autres restent en colonne
étroite (formulaires, lecture). Jamais de défilement horizontal : les tableaux deviennent des cartes empilées sur téléphone.

## Mouvement
Durées et courbes dans `globals.css` (`--dur-*`, `--ease-*`), réduction des animations respectée. Voir `docs/ANIMATIONS.md`.

## App installée (PWA)
Écran de démarrage et images de lancement iPhone : fond sombre fixe `#101113` (`STARTUP_BG`, `src/lib/startup-images.ts`), tuile à la couleur d'accent du resto.
Icône d'un resto : `/r/[slug]/icon/[taille]` (sigle en Inter SemiBold sur l'accent). Sans resto : `public/icons/neutral/`. L'espace `/super` a sa propre identité
(`SUPER_BRAND`) et n'est pas installable.

## Règles de contribution
1. Couleur, taille, rayon : uniquement via les jetons ci-dessus. Pas de `#hex` ni de `text-[15px]` dans un écran.
2. Besoin d'un bouton, d'un champ, d'une carte : prendre le composant du kit ; s'il manque une variante, l'ajouter au kit.
3. Un message utilisateur n'a pas d'emoji ; `tests/no-emoji-ui.test.ts` échoue sinon.
4. Vérifier l'écran en 390 / 820 / 1280 px, sombre et clair : pas de défilement horizontal, pas de texte coupé, contrastes, cibles ≥ 44 px.
