"use client";

import { CoursesGate } from "@/components/courses/Gate";
import { Journal } from "@/components/courses/Journal";
import { Alert, BackLink } from "@/components/ui";

/** Journal des courses : réservé au responsable. */
export default function JournalPage() {
  return (
    <CoursesGate title="Journal" subtitle="Qui a fait quoi, et quand.">
      {(info) => (
        <>
          <div className="mb-4"><BackLink href="/courses" label="Retour à Courses" /></div>
          {info.responsable ? <Journal /> : <Alert tone="info">Page réservée au responsable.</Alert>}
        </>
      )}
    </CoursesGate>
  );
}
