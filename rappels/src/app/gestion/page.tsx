"use client";

import Link from "next/link";
import { CalendarDays, CalendarRange, ChevronRight, ClipboardList, FlaskConical, KeyRound, ListChecks, Users, type LucideIcon } from "lucide-react";
import { ManagerOnly } from "@/components/RoleGate";
import { Icon, PageHeader } from "@/components/ui";

const ENTRIES: { href: string; icon: LucideIcon; title: string; text: string }[] = [
  { href: "/suivi", icon: ClipboardList, title: "Suivi du service", text: "Où en est chaque caissier, tâche par tâche." },
  { href: "/taches", icon: ListChecks, title: "Tâches et missions", text: "Tâches à cocher, missions à rappeler. Créer, modifier, mettre en pause." },
  { href: "/membres", icon: KeyRound, title: "Équipe et accès", text: "Inviter avec un code, changer les rôles, retirer un membre." },
  { href: "/equipe", icon: Users, title: "Planning équipe", text: "Qui travaille quand, et l'historique des changements." },
  { href: "/planning", icon: CalendarDays, title: "Mon planning", text: "Tes jours, Jour ou Soir : tes tâches en dépendent." },
  { href: "/semaine", icon: CalendarRange, title: "Ma semaine", text: "Tes tâches jour par jour." },
  { href: "/test", icon: FlaskConical, title: "Mode test", text: "Vérifier que tout fonctionne, sans déranger l'équipe." },
];

/** « Gestion » : tout ce que le responsable gère, regroupé dans un seul onglet (la barre du bas garde 5 onglets au plus). */
export default function ManagePage() {
  return (
    <ManagerOnly>
      <PageHeader title="Gestion" subtitle="Tout ce que tu gères, au même endroit." />
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ENTRIES.map((e) => (
          <li key={e.href}>
            <Link href={e.href} className="flex min-h-16 items-center gap-4 rounded-card border border-hairline bg-surface p-4 transition-colors hover:bg-surface-2">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted">
                <Icon icon={e.icon} size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-fg">{e.title}</span>
                <span className="block text-small text-muted">{e.text}</span>
              </span>
              <Icon icon={ChevronRight} className="shrink-0 text-subtle" />
            </Link>
          </li>
        ))}
      </ul>
    </ManagerOnly>
  );
}
