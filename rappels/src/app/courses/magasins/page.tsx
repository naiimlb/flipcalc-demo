"use client";

import { ShieldAlert } from "lucide-react";
import { CoursesGate } from "@/components/courses/Gate";
import { MagasinsAdmin } from "@/components/courses/Magasins";
import { BackLink, ButtonLink, EmptyState } from "@/components/ui";

/** Gérer les magasins (responsable) : ajouter, renommer, ordre, fournisseur lié, archiver. */
export default function MagasinsPage() {
  return (
    <CoursesGate title="Magasins" subtitle="Ajoute, renomme et classe tes magasins.">
      {(info) =>
        info.responsable ? (
          <div className="max-w-2xl">
            <div className="mb-4"><BackLink href="/courses" label="Retour à Courses" /></div>
            <MagasinsAdmin />
          </div>
        ) : (
          <EmptyState icon={ShieldAlert} title="Page réservée au responsable">
            <ButtonLink href="/courses" variant="primary">Retour à Courses</ButtonLink>
          </EmptyState>
        )
      }
    </CoursesGate>
  );
}
