"use client";

import { Settings2 } from "lucide-react";
import { CoursesGate } from "@/components/courses/Gate";
import { MagasinCards } from "@/components/courses/Magasins";
import { ButtonLink } from "@/components/ui";

/** Courses : une carte par magasin. Les listes, le mode magasin et les comptes rendus arrivent aux étapes suivantes. */
export default function CoursesPage() {
  return (
    <CoursesGate title="Courses" subtitle="Tes listes d'achats par magasin.">
      {(info) => (
        <>
          {info.responsable && (
            <div className="mb-4">
              <ButtonLink href="/courses/magasins" icon={Settings2}>Gérer les magasins</ButtonLink>
            </div>
          )}
          <MagasinCards />
        </>
      )}
    </CoursesGate>
  );
}
