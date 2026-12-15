"use client";

import { use } from "react";
import { CoursesGate } from "@/components/courses/Gate";
import { MagasinMode } from "@/components/courses/MagasinMode";
import { Terminer } from "@/components/courses/Terminer";

/** Mode magasin : les courses, en grand, à une main. */
export default function MagasinPage({ params }: { params: Promise<{ magasin: string }> }) {
  const { magasin } = use(params);
  return <CoursesGate title="Courses" bare>{() => <MagasinMode id={magasin} terminer={(m, lignes, enAttente, sync) => <Terminer magasin={m} lignes={lignes} enAttente={enAttente} sync={sync} />} />}</CoursesGate>;
}
