"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Card, EmptyState } from "@/components/ui";
import { journalTexte, type JournalLigne } from "@/lib/courses";
import { listJournal } from "@/lib/courses-data";
import { serviceConfig } from "@/lib/service";

const quand = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(",", "").replace(":", "h");

/** Qui a ajouté, acheté, modifié, décidé : les 100 dernières actions (responsable). */
export function Journal() {
  const [rows, setRows] = useState<JournalLigne[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void listJournal(100).then(setRows, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger le journal."));
  }, []);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!rows) return <Skeleton />;
  if (rows.length === 0) return <EmptyState icon={History} title="Journal vide" text="Les actions sur les listes apparaîtront ici." />;
  return (
    <Card as="section" aria-label="Journal" pad={false}>
      <ul className="divide-y divide-hairline">
        {rows.map((r, i) => (
          <li key={`${r.at}-${i}`} className="flex items-start gap-3 px-4 py-2.5 md:px-5">
            <span className="w-24 shrink-0 text-small text-subtle tnum">{quand(r.at)}</span>
            <span className="min-w-0 flex-1 break-words text-body text-fg">{journalTexte(r)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
