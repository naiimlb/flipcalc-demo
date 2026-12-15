"use client";

import { use } from "react";
import { CoursesGate } from "@/components/courses/Gate";
import { ListeMagasin } from "@/components/courses/Liste";

/** La liste de courses d'un magasin. */
export default function ListePage({ params }: { params: Promise<{ magasin: string }> }) {
  const { magasin } = use(params);
  return <CoursesGate title="Courses" bare>{() => <ListeMagasin id={magasin} />}</CoursesGate>;
}
