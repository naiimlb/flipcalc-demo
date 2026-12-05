"use client";

import Link from "next/link";
import { Header } from "@/components/Header";
import { ManagerOnly } from "@/components/RoleGate";

const ENTRIES = [
  { href: "/suivi", emoji: "📋", title: "Suivi du service", text: "Où en est chaque caissier, tâche par tâche." },
  { href: "/taches", emoji: "✅", title: "Tâches et missions", text: "Tâches à cocher, missions à rappeler. Créer, modifier, mettre en pause." },
  { href: "/membres", emoji: "🔑", title: "Équipe et accès", text: "Inviter avec un code, changer les rôles, retirer un membre." },
  { href: "/equipe", emoji: "👥", title: "Planning équipe", text: "Qui travaille quand, et l'historique des changements." },
  { href: "/planning", emoji: "📅", title: "Mon planning", text: "Tes jours, Jour ou Soir : tes tâches en dépendent." },
  { href: "/semaine", emoji: "🗓️", title: "Ma semaine", text: "Tes tâches jour par jour." },
  { href: "/test", emoji: "🧪", title: "Mode test", text: "Vérifier que tout fonctionne, sans déranger l'équipe." },
] as const;

/** « Gestion » : tout ce que le responsable gère, regroupé dans un seul onglet (la barre du bas garde 5 onglets au plus). */
export default function ManagePage() {
  return (
    <ManagerOnly>
      <Header title="Gestion" />
      <ul className="space-y-3">
        {ENTRIES.map((e) => (
          <li key={e.href}>
            <Link href={e.href} className="flex min-h-16 items-center gap-4 rounded-3xl bg-white p-4 shadow-card">
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-pink-soft text-2xl">{e.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-extrabold leading-snug">{e.title}</span>
                <span className="block text-[13px] font-medium text-mute">{e.text}</span>
              </span>
              <span aria-hidden className="text-2xl font-extrabold text-pink">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </ManagerOnly>
  );
}
