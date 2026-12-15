"use client";

import { use } from "react";
import { CoursesEcran } from "@/components/courses/Ecran";

/** Lien direct « faire les courses » d'un magasin : même écran, déjà en courses. */
export default function MagasinPage({ params }: { params: Promise<{ magasin: string }> }) {
  const { magasin } = use(params);
  return <CoursesEcran magasinId={magasin} demarrer />;
}
