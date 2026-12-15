"use client";

import { ShoppingCart } from "lucide-react";
import { CoursesGate } from "@/components/courses/Gate";
import { EmptyState } from "@/components/ui";

/** Courses : une liste par magasin, le mode magasin et les comptes rendus arrivent aux étapes suivantes. */
export default function CoursesPage() {
  return (
    <CoursesGate title="Courses" subtitle="Tes listes d'achats par magasin.">
      {() => <EmptyState icon={ShoppingCart} title="Aucune liste pour l'instant" text="Les magasins et les listes arrivent bientôt." />}
    </CoursesGate>
  );
}
