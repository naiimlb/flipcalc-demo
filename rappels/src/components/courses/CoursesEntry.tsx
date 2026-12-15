"use client";

import Link from "next/link";
import { ChevronRight, ShoppingCart } from "lucide-react";
import { useCoursesInfo } from "@/lib/courses-data";
import { useAppState } from "@/lib/store";

/** Raccourci vers Courses sur l'accueil : visible seulement si le module est ouvert à cette personne. */
export function CoursesEntry() {
  const app = useAppState();
  const info = useCoursesInfo(app?.profile.restoId);
  if (!info?.actif) return null;
  return (
    <Link href="/courses" className="group mb-4 flex min-h-16 items-center gap-3 rounded-card border border-hairline bg-surface p-4 transition-colors hover:bg-surface-2">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-control border border-hairline bg-surface-2 text-muted">
        <ShoppingCart size={20} strokeWidth={1.5} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium text-fg">Courses</span>
        <span className="block text-small text-muted">Prépare ta liste et fais les courses.</span>
      </span>
      <ChevronRight aria-hidden size={18} strokeWidth={1.5} className="text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
