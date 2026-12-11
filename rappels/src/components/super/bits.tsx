"use client";

import { LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, EmptyState } from "@/components/ui";
import { reloadTo } from "@/lib/super-data";

/** Charge des données de l'espace super admin ; `reload()` les relit. Une erreur (session finie, réseau) est rendue en texte. */
export function useLoad<T>(fn: () => Promise<T>): { data: T | null; error: string; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    let alive = true;
    ref.current().then(
      (d) => alive && (setData(d), setError("")),
      (e) => alive && setError(e instanceof Error ? e.message : "Impossible de charger."),
    );
    return () => {
      alive = false;
    };
  }, [version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload };
}

/** Session finie ou illisible : retour à l'entrée par un rechargement complet. */
export function SessionEnded({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-[520px] pt-8">
      <EmptyState icon={LockKeyhole} title="Session terminée" text={message}>
        <Button variant="primary" onClick={() => reloadTo("/super/entree")}>Retour à l&apos;entrée</Button>
      </EmptyState>
    </div>
  );
}

export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** « aujourd'hui », « hier », « il y a 5 j », « il y a 3 mois » ; « jamais » sans date. */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "jamais";
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "hier";
  if (days < 31) return `il y a ${days} j`;
  const months = Math.floor(days / 30);
  return months < 12 ? `il y a ${months} mois` : `il y a ${Math.floor(months / 12)} an${months >= 24 ? "s" : ""}`;
}
