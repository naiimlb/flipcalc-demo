"use client";

import { use } from "react";
import { CoursesGate } from "@/components/courses/Gate";
import { CompteRendu } from "@/components/courses/ComptesRendus";

/** Un compte rendu de courses. */
export default function CompteRenduPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CoursesGate title="Compte rendu" bare>{(info) => <CompteRendu id={id} responsable={info.responsable} />}</CoursesGate>;
}
