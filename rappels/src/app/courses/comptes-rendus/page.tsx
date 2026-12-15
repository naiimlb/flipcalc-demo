"use client";

import { CoursesGate } from "@/components/courses/Gate";
import { ListeComptesRendus } from "@/components/courses/ComptesRendus";
import { BackLink } from "@/components/ui";

/** Les comptes rendus des courses terminées. */
export default function ComptesRendusPage() {
  return (
    <CoursesGate title="Comptes rendus" subtitle="Ce qui a été acheté, ce qui manque.">
      {() => (
        <>
          <div className="mb-4"><BackLink href="/courses" label="Retour à Courses" /></div>
          <ListeComptesRendus />
        </>
      )}
    </CoursesGate>
  );
}
