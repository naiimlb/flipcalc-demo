"use client";

import type { ReactNode } from "react";
import { Settings, ShoppingCart } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { useCoursesInfo, type CoursesInfo } from "@/lib/courses-data";
import { useAppState } from "@/lib/store";

/**
 * Enveloppe des écrans Courses : vérifie que le module est ouvert à CETTE personne (module allumé pour le resto, et responsable ou accès donné),
 * sinon explique. (La base refuse de toute façon : ceci évite seulement de montrer un écran inutilisable.)
 */
export function CoursesGate({ title, subtitle, bare, children }: { title: string; subtitle?: string; /** Sans titre : l'écran pose son propre en-tête. */ bare?: boolean; children: (info: CoursesInfo) => ReactNode }) {
  const app = useAppState();
  const info = useCoursesInfo(app?.profile.restoId);
  if (!app || !info) return <Skeleton />;
  if (!info.actif) {
    const manager = app.profile.role === "responsable";
    return (
      <>
        <PageHeader title="Courses" />
        <EmptyState
          icon={ShoppingCart}
          title={manager ? "Courses n'est pas activé" : "Courses n'est pas ouvert à ton compte"}
          text={manager ? "Active le module Courses dans l'administration du resto." : "Demande à ton responsable de t'y donner accès."}
        >
          {manager && <ButtonLink href="/admin" variant="primary" icon={Settings}>Administration</ButtonLink>}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {!bare && <PageHeader title={title} subtitle={subtitle} />}
      {children(info)}
    </>
  );
}
