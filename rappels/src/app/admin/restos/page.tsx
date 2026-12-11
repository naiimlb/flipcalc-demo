"use client";

import { ArrowLeft, KeyRound, Settings2, ShieldAlert, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FreshCode, NewRestoForm, shareText, type Fresh } from "@/components/admin/NewResto";
import { ErrorLine } from "@/components/admin/ui";
import { Skeleton } from "@/components/Skeleton";
import { createResto, inviteResponsable, isPlatformAdmin, listRestos, type RestoRow } from "@/lib/admin-data";
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
import { installLink } from "@/lib/team-admin";

/** Plateforme : tous les restos, en créer un nouveau (avec un code pour son premier responsable). Réservé à l'administrateur. */
export default function RestosPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [list, setList] = useState<RestoRow[] | null>(null);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => void listRestos().then(setList, (e) => setError(e instanceof Error ? e.message : "Impossible de charger.")), []);
  useEffect(() => {
    void isPlatformAdmin().then((ok) => {
      setAllowed(ok);
      if (ok) reload();
    });
  }, [reload]);

  async function newCode(r: RestoRow) {
    setBusy(true);
    setError("");
    try {
      const c = await inviteResponsable(r.id);
      setFresh({ nom: r.nom, slug: r.slug, code: c.code });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  if (allowed === null) return <Skeleton />;
  if (!allowed) {
    return (
      <EmptyState icon={ShieldAlert} title="Page réservée à l'administrateur" text="Seul l'administrateur de la plateforme crée et gère les restos.">
        <ButtonLink variant="primary" href="/reglages">Retour aux réglages</ButtonLink>
      </EmptyState>
    );
  }

  return (
    <>
      <PageHeader title="Les restos" subtitle="Tous les restos de la plateforme" actions={<ButtonLink icon={ArrowLeft} href="/reglages">Réglages</ButtonLink>} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {fresh && <FreshCode fresh={fresh} onClose={() => setFresh(null)} />}
          <NewRestoForm
            takenSlugs={list?.map((r) => r.slug) ?? []}
            create={createResto}
            onCreated={(f) => {
              setFresh(f);
              reload();
            }}
          />
          <ErrorLine text={error} />
        </div>

        <Card as="section" aria-label="Restos">
          <SectionTitle>{`Restos${list ? ` (${list.length})` : ""}`}</SectionTitle>
          {list === null ? (
            <p className="text-small text-muted">Chargement…</p>
          ) : (
            <ul className="space-y-3">
              {list.map((r) => (
                <li key={r.id} className="rounded-control border border-hairline bg-surface-2 p-3">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-11 min-w-14 items-center justify-center rounded-control px-2 text-body font-semibold" style={{ background: r.brand.colors.primary, color: "#fff" }}>{r.sigle}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-body font-medium text-fg">{r.nom}</span>
                        {!r.actif && <Badge tone="warn">Suspendu</Badge>}
                      </span>
                      <span className="block text-small text-muted">/r/{r.slug} · {r.nbMembres} membre{r.nbMembres > 1 ? "s" : ""} · {r.nbResponsables} responsable{r.nbResponsables > 1 ? "s" : ""}</span>
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ButtonLink icon={Settings2} href={`/admin?resto=${r.id}`}>Régler</ButtonLink>
                    <Button variant="secondary" icon={KeyRound} disabled={busy} onClick={() => void newCode(r)}>Code responsable</Button>
                    <Button variant="secondary" icon={Smartphone} onClick={() => void shareText(r.nom, `Installe l'app ${r.nom} : ${installLink(r.slug)}`, installLink(r.slug))}>Lien</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
