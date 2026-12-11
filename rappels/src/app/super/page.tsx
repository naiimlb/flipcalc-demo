"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Section } from "@/components/admin/ui";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
import { fetchJournal, fetchMoi, fetchRestos, journalText, reloadTo, type JournalLine, type SuperMoi, type SuperResto } from "@/lib/super-data";

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Tile({ n, label, href, tone }: { n: number; label: string; href: string; tone?: "warn" }) {
  return (
    <Link href={href} className={`block min-h-[88px] rounded-2xl border-2 p-3 ${tone === "warn" && n > 0 ? "border-pink bg-pink-soft" : "border-line bg-white"}`}>
      <span className="block text-3xl font-extrabold">{n}</span>
      <span className="block text-sm font-semibold text-mute">{label}</span>
    </Link>
  );
}

/** Accueil du super admin : l'état de la plateforme en un coup d'œil et l'accès à chaque rubrique. */
export default function SuperPage() {
  const [data, setData] = useState<{ moi: SuperMoi; restos: SuperResto[]; journal: JournalLine[] } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([fetchMoi(), fetchRestos(), fetchJournal(5)]).then(
      ([moi, restos, journal]) => alive && (setData({ moi, restos, journal }), setError("")),
      (e) => alive && setError(e instanceof Error ? e.message : "Impossible de charger."),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (error && !data) {
    return (
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">Session terminée</p>
        <p className="mt-2 text-sm text-mute">{error}</p>
        <button type="button" onClick={() => reloadTo("/connexion")} className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour à la connexion</button>
      </div>
    );
  }
  if (!data) return <Skeleton />;
  const { moi, restos, journal } = data;
  const count = (s: SuperResto["statut"]) => restos.filter((r) => r.statut === s).length;
  const membres = restos.filter((r) => r.statut !== "corbeille").reduce((n, r) => n + r.nbMembres, 0);

  return (
    <>
      <Header title="Super admin" />
      <div className="space-y-4">
        {moi.essaisRates > 0 && (
          <p role="status" className="rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep">
            ⚠️ {moi.essaisRates} essai{moi.essaisRates > 1 ? "s" : ""} raté{moi.essaisRates > 1 ? "s" : ""} depuis ta dernière visite.{" "}
            <Link href="/super/securite" className="underline">Voir le journal</Link>
          </p>
        )}
        {moi.codeCourt && (
          <p role="note" className="rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep">
            ⚠️ Ton code d&apos;accès est court : on peut le deviner. <Link href="/super/securite" className="underline">Le changer</Link>
          </p>
        )}

        <Section title="Les restos" hint={`Ta session se termine le ${fmt(moi.expireLe)} (${moi.sessionHeures} h maximum).`}>
          <div className="grid grid-cols-2 gap-3">
            <Tile n={count("actif")} label="actifs" href="/super/restos" />
            <Tile n={count("suspendu")} label="suspendus" href="/super/restos" tone="warn" />
            <Tile n={count("corbeille")} label="à la corbeille" href="/super/restos#corbeille" />
            <Tile n={membres} label="membres en tout" href="/super/restos" />
          </div>
          <Link href="/super/restos" className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pink text-base font-extrabold text-white shadow-pop">🏢 Gérer les restos</Link>
        </Section>

        <Section title="Dernières actions" hint="Rien ne peut être modifié ni effacé dans le journal.">
          {journal.length === 0 ? (
            <p className="text-sm text-mute">Rien pour le moment.</p>
          ) : (
            <ul className="divide-y divide-line">
              {journal.map((l) => (
                <li key={l.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="font-semibold">{journalText(l)}</span>
                  <span className="shrink-0 text-xs text-mute">{fmt(l.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/super/securite" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline underline-offset-4">Sécurité et journal complet →</Link>
        </Section>
      </div>
    </>
  );
}
