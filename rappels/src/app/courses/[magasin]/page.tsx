"use client";

import { use } from "react";
import { CoursesEcran } from "@/components/courses/Ecran";

/** Lien direct vers la liste d'un magasin : même écran que /courses, sur ce magasin. */
export default function ListePage({ params }: { params: Promise<{ magasin: string }> }) {
  const { magasin } = use(params);
  return <CoursesEcran magasinId={magasin} />;
}
