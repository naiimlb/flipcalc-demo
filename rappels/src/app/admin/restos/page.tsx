"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FreshCode, NewRestoForm, shareText, type Fresh } from "@/components/admin/NewResto";
import { ErrorLine, ghostBtn, Section } from "@/components/admin/ui";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
import { createResto, inviteResponsable, isPlatformAdmin, listRestos, type RestoRow } from "@/lib/admin-data";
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
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">Page réservée à l&apos;administrateur</p>
        <p className="mt-2 text-sm text-mute">Seul l&apos;administrateur de la plateforme crée et gère les restos.</p>
        <Link href="/reglages" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour aux réglages</Link>
      </div>
    );
  }

  return (
    <>
      <Header title="Les restos" />
      <div className="space-y-4">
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

        <Section title={`Restos${list ? ` (${list.length})` : ""}`}>
          {list === null ? (
            <p className="text-sm text-mute">Chargement…</p>
          ) : (
            <ul className="space-y-3">
              {list.map((r) => (
                <li key={r.id} className="rounded-2xl border-2 border-line p-3">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-11 min-w-14 items-center justify-center rounded-xl px-2 text-base font-extrabold text-white" style={{ background: r.brand.colors.primary }}>{r.sigle}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-extrabold">{r.nom}{r.parDefaut ? " · par défaut" : ""}</span>
                      <span className="block text-xs text-mute">/r/{r.slug} · {r.nbMembres} membre{r.nbMembres > 1 ? "s" : ""} · {r.nbResponsables} responsable{r.nbResponsables > 1 ? "s" : ""}</span>
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/admin?resto=${r.id}`} className={`${ghostBtn} inline-flex items-center`}>⚙️ Régler</Link>
                    <button type="button" disabled={busy} onClick={() => void newCode(r)} className={ghostBtn}>🔑 Code responsable</button>
                    <button type="button" onClick={() => void shareText(r.nom, `Installe l'app ${r.nom} : ${installLink(r.slug)}`, installLink(r.slug))} className={ghostBtn}>📲 Lien</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Link href="/reglages" className="inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline underline-offset-4">← Réglages</Link>
      </div>
    </>
  );
}
