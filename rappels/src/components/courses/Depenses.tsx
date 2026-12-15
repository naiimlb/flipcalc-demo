"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Receipt } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Card, CardHeader, EmptyState, Stat } from "@/components/ui";
import { depensesParMagasin, depensesParMois, fmtEuro, moisDe, moisLabel, type Depense, type Sortie, type SortiePrive } from "@/lib/courses";
import { listPrives, listSorties } from "@/lib/courses-data";
import { urlSignee } from "@/lib/courses-photos";
import { serviceConfig } from "@/lib/service";

const quand = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: serviceConfig().tz });

/** Lien vers la photo du ticket (adresse temporaire résolue à l'avance : un lien ordinaire, ouvert dans un nouvel onglet). */
function TicketLien({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void urlSignee(path).then((u) => alive && setUrl(u));
    return () => { alive = false; };
  }, [path]);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-control items-center gap-1 text-small text-accent-ink underline underline-offset-2"><Receipt aria-hidden size={14} />Ticket</a> : null;
}

/** Dépenses de courses (responsable) : total par mois sur 6 mois, par magasin pour le mois choisi, et la liste des sorties avec leur ticket. */
export function Depenses() {
  const [data, setData] = useState<{ sorties: Sortie[]; prives: Record<string, SortiePrive> } | null>(null);
  const [error, setError] = useState("");
  const [mois, setMois] = useState<string | null>(null);
  useEffect(() => {
    void Promise.all([listSorties(300), listPrives(300)]).then(([sorties, prives]) => setData({ sorties, prives }), (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger les dépenses."));
  }, []);

  const items = useMemo<(Depense & { id: string; ticket: string | null; par: string | null })[]>(
    () => (data?.sorties ?? []).flatMap((s) => {
      const p = data?.prives[s.id];
      return p?.total != null ? [{ id: s.id, termineeLe: s.termineeLe, magasinNom: s.magasinNom, total: p.total, ticket: p.ticketPath, par: s.parPrenom }] : [];
    }),
    [data],
  );
  const parMois = useMemo(() => depensesParMois(items, new Date()), [items]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Skeleton />;
  if (items.length === 0) return <EmptyState icon={Receipt} title="Aucune dépense saisie" text="Les prix notés pendant les courses apparaissent ici, par mois et par magasin." />;

  const choisi = mois ?? parMois[parMois.length - 1]!.mois;
  const ligneMois = parMois.find((m) => m.mois === choisi);
  const max = Math.max(...parMois.map((m) => m.total), 1);
  const magasins = depensesParMagasin(items, choisi);
  const sorties = items.filter((i) => moisDe(i.termineeLe) === choisi);

  return (
    <div className="space-y-4">
      <Card as="section" aria-label="Dépenses par mois">
        <CardHeader title="Par mois" />
        <ul className="space-y-2">
          {parMois.map((m) => (
            <li key={m.mois}>
              <button type="button" onClick={() => setMois(m.mois)} aria-pressed={m.mois === choisi} className={`flex min-h-control w-full items-center gap-3 rounded-control px-2 text-left transition-colors hover:bg-surface-2 ${m.mois === choisi ? "bg-surface-2" : ""}`}>
                <span className="w-32 shrink-0 text-small capitalize text-muted">{moisLabel(m.mois)}</span>
                <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((m.total / max) * 100)}%` }} /></span>
                <span className="w-24 shrink-0 text-right text-body text-fg tnum">{fmtEuro(m.total)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card as="section" aria-label="Par magasin">
          <CardHeader title={`Par magasin, ${moisLabel(choisi)}`} />
          <div className="mb-3 grid grid-cols-2 gap-3">
            <Stat label="Total du mois" value={fmtEuro(ligneMois?.total ?? 0)} />
            <Stat label="Sorties" value={ligneMois?.nb ?? 0} />
          </div>
          {magasins.length === 0 ? <p className="text-body text-muted">Aucune dépense ce mois-ci.</p> : (
            <ul className="divide-y divide-hairline">
              {magasins.map((m) => (
                <li key={m.magasin} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 break-words text-body text-fg">{m.magasin}<span className="ml-2 text-small text-muted">{m.nb} {m.nb > 1 ? "sorties" : "sortie"}</span></span>
                  <span className="shrink-0 text-body font-medium text-fg tnum">{fmtEuro(m.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card as="section" aria-label="Sorties du mois">
          <CardHeader title="Sorties du mois" />
          {sorties.length === 0 ? <p className="text-body text-muted">Aucune sortie ce mois-ci.</p> : (
            <ul className="divide-y divide-hairline">
              {sorties.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2">
                  <Link href={`/courses/comptes-rendus/${s.id}`} className="inline-flex min-h-control min-w-0 items-center break-words text-body text-fg underline-offset-2 hover:underline">
                    {quand(s.termineeLe)} · {s.magasinNom}{s.par ? ` · ${s.par}` : ""}
                  </Link>
                  <span className="flex shrink-0 items-center gap-3">
                    {s.ticket && <TicketLien path={s.ticket} />}
                    <span className="text-body font-medium text-fg tnum">{fmtEuro(s.total)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
