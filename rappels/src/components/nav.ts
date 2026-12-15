import { Calculator, CalendarDays, CalendarRange, ClipboardList, FlaskConical, Home, KeyRound, ListChecks, Package, Settings, ShoppingCart, Users, Wallet, type LucideIcon } from "lucide-react";
import type { Role } from "@/lib/types";

// Menu de l'app : UNE seule définition pour la barre latérale (tablette, PC) et la palette de recherche.
// (La barre du bas du téléphone garde ses 5 onglets : voir TabBar.tsx.) Les routes ne changent pas.

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Préfixes de chemin pour lesquels l'entrée reste active (par défaut : son propre chemin). */
  match?: string[];
  /** Raccourci clavier : « g » puis cette touche. */
  key?: string;
  /** Visible seulement si le module Stock est allumé pour ce resto. */
  needsStock?: boolean;
  /** Visible seulement si le module Courses est ouvert à cette personne (module allumé, et responsable ou accès donné). */
  needsCourses?: boolean;
};
export type NavGroup = { title: string; items: NavItem[] };

const ACCUEIL = (label: string): NavItem => ({ href: "/", label, icon: Home, key: "a" });
const CAISSE: NavItem = { href: "/caisse", label: "Caisse", icon: Calculator, key: "c" };
const STOCK: NavItem = { href: "/stock", label: "Stock", icon: Package, key: "s", needsStock: true };
const COURSES: NavItem = { href: "/courses", label: "Courses", icon: ShoppingCart, key: "o", needsCourses: true };
const PAIE: NavItem = { href: "/paie", label: "Ma paie", icon: Wallet, key: "m" };
const REGLAGES: NavItem = { href: "/reglages", label: "Réglages", icon: Settings, key: "r" };

export function navGroups(role: Role, stockOn: boolean, coursesOn = false): NavGroup[] {
  const groups: NavGroup[] =
    role === "responsable"
      ? [
          { title: "Service", items: [ACCUEIL("Accueil"), { href: "/suivi", label: "Suivi du service", icon: ClipboardList, key: "u" }, CAISSE] },
          {
            title: "Gestion",
            items: [
              { href: "/taches", label: "Tâches et missions", icon: ListChecks, match: ["/taches", "/tache", "/missions"], key: "t" },
              { href: "/equipe", label: "Planning équipe", icon: Users, key: "e" },
              { href: "/membres", label: "Équipe et accès", icon: KeyRound },
              STOCK,
              COURSES,
            ],
          },
          {
            title: "Mon espace",
            items: [
              { href: "/planning", label: "Mon planning", icon: CalendarDays, key: "p" },
              { href: "/semaine", label: "Ma semaine", icon: CalendarRange },
              PAIE,
              { href: "/test", label: "Mode test", icon: FlaskConical },
              REGLAGES,
            ],
          },
        ]
      : [
          { title: "Service", items: [ACCUEIL("Aujourd'hui"), CAISSE, STOCK, COURSES] },
          { title: "Mon espace", items: [{ href: "/planning", label: "Planning", icon: CalendarDays, key: "p" }, PAIE, REGLAGES] },
        ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => (!i.needsStock || stockOn) && (!i.needsCourses || coursesOn)) })).filter((g) => g.items.length > 0);
}

export const isActivePath = (pathname: string, item: NavItem): boolean => {
  if (item.href === "/") return pathname === "/";
  return (item.match ?? [item.href]).some((p) => pathname === p || pathname.startsWith(`${p}/`));
};
