"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FreshCode, installLink, NewRestoForm, shareText, type Fresh } from "@/components/admin/NewResto";
import { ErrorLine, field, ghostBtn, label, Section } from "@/components/admin/ui";
import { Header } from "@/components/Header";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { inviteResponsable } from "@/lib/admin-data";
import { createRestoSuper, fetchRestos, purgeResto, restoreResto, suspendResto, trashResto, type SuperResto } from "@/lib/super-data";
import { showToast } from "@/lib/toast";

type Action = { kind: "suspend" | "reactivate" | "trash" | "purge"; resto: SuperResto };

const BADGE: Record<SuperResto["statut"], { text: string; cls: string }> = {
  actif: { text: "Actif", cls: "bg-canvas text-ink" },
  suspendu: { text: "Suspendu", cls: "bg-pink-soft text-pink-deep" },
  corbeille: { text: "Corbeille", cls: "bg-ink text-white" },
};

/** Confirmation avant toute action sensible. La purge définitive demande de recopier le nom exact du resto. */
function ConfirmSheet({ action, onDone, onClose }: { action: Action; onDone: (msg: string) => void; onClose: () => void }) {
  const { kind, resto } = action;
  const closeRef = useRef<(() => void) | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const copy = {
    suspend: { title: `Suspendre ${resto.nom} ?`, body: `Ses ${resto.nbMembres} membre${resto.nbMembres > 1 ? "s" : ""} ne voient plus rien et ne reçoivent plus de rappels. Rien n'est effacé : tu peux réactiver à tout moment.`, ok: "Suspendre", done: "Resto suspendu" },
    reactivate: { title: `Réactiver ${resto.nom} ?`, body: "Ses membres retrouvent tout, exactement comme avant.", ok: "Réactiver", done: "Resto réactivé" },
    trash: { title: `Mettre ${resto.nom} à la corbeille ?`, body: "Plus personne n'y a accès. Rien n'est effacé : tu peux le restaurer depuis la corbeille, ou le supprimer pour de bon plus tard.", ok: "Mettre à la corbeille", done: "Resto à la corbeille" },
    purge: { title: `Supprimer ${resto.nom} définitivement ?`, body: "Tâches, missions, stock, équipe, codes : tout ce resto est effacé et ne pourra pas être récupéré. Les comptes des personnes restent. Pour confirmer, recopie le nom exact du resto.", ok: "Supprimer pour de bon", done: "Resto supprimé" },
  }[kind];

  async function run() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "suspend") await suspendResto(resto.id, true);
      else if (kind === "reactivate") await suspendResto(resto.id, false);
      else if (kind === "trash") await trashResto(resto.id);
      else await purgeResto(resto.id, typed);
      onDone(copy.done);
      closeRef.current?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }
  const danger = kind === "trash" || kind === "purge";
  return (
    <Sheet label={copy.title} onClose={onClose} closeRef={closeRef}>
      <h2 className="h-street text-2xl">{copy.title}</h2>
      {resto.parDefaut && kind === "suspend" && <p className="mt-2 rounded-2xl bg-pink-soft px-3 py-2 text-sm font-bold text-pink-deep">⚠️ C&apos;est le resto par défaut : toute son équipe sera bloquée.</p>}
      <p className="mt-2 text-[15px] text-ink/80">{copy.body}</p>
      {kind === "purge" && (
        <>
          <label htmlFor="purge-nom" className={label}>Nom du resto</label>
          <input id="purge-nom" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={resto.nom} className={field} />
        </>
      )}
      <ErrorLine text={error} />
      <div className="mt-5 flex flex-col gap-2">
        <button type="button" disabled={busy || (kind === "purge" && typed !== resto.nom)} onClick={() => void run()} className={`min-h-12 w-full rounded-full text-base font-extrabold text-white disabled:opacity-40 ${danger ? "bg-ink" : "bg-pink shadow-pop"}`}>{busy ? "…" : copy.ok}</button>
        <button type="button" onClick={() => closeRef.current?.()} className="min-h-11 text-sm font-bold text-mute underline">Annuler</button>
      </div>
    </Sheet>
  );
}

function RestoCard({ r, busy, onAction, onCode, onRestored }: { r: SuperResto; busy: boolean; onAction: (a: Action) => void; onCode: (r: SuperResto) => void; onRestored: () => void }) {
  const b = BADGE[r.statut];
  return (
    <li className="rounded-2xl border-2 border-line p-3" data-statut={r.statut}>
      <div className="flex items-center gap-3">
        <span className="inline-flex h-11 min-w-14 items-center justify-center rounded-xl px-2 text-base font-extrabold text-white" style={{ background: r.brand.colors.primary }}>{r.sigle}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-extrabold">{r.nom}{r.parDefaut ? " · par défaut" : ""}</span>
          <span className="block text-xs text-mute">/r/{r.slug} · {r.nbMembres} membre{r.nbMembres > 1 ? "s" : ""} · {r.nbResponsables} responsable{r.nbResponsables > 1 ? "s" : ""}</span>
        </span>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${b.cls}`}>{b.text}</span>
      </div>
      {r.statut === "corbeille" ? (
        <>
          <p className="mt-2 text-sm text-mute">À la corbeille depuis {r.joursCorbeille === 0 ? "aujourd'hui" : `${r.joursCorbeille} jour${(r.joursCorbeille ?? 0) > 1 ? "s" : ""}`}. Rien n&apos;est effacé tant que tu ne le supprimes pas pour de bon.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void onAction({ kind: "purge", resto: r })} className={ghostBtn}>🗑 Supprimer définitivement</button>
            <RestoreButton r={r} busy={busy} onRestored={onRestored} />
          </div>
        </>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/super/restos/${r.id}`} className={`${ghostBtn} inline-flex items-center`}>⚙️ Régler</Link>
          <button type="button" disabled={busy} onClick={() => onAction({ kind: r.statut === "suspendu" ? "reactivate" : "suspend", resto: r })} className={ghostBtn}>{r.statut === "suspendu" ? "▶️ Réactiver" : "⏸ Suspendre"}</button>
          <button type="button" disabled={busy} onClick={() => onCode(r)} className={ghostBtn}>🔑 Code responsable</button>
          <button type="button" onClick={() => void shareText(r.nom, `Installe l'app ${r.nom} : ${installLink(r.slug)}`, installLink(r.slug))} className={ghostBtn}>📲 Lien</button>
          {r.parDefaut ? (
            <span className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-mute">🔒 Protégé : ne peut pas être supprimé</span>
          ) : (
            <button type="button" disabled={busy} onClick={() => onAction({ kind: "trash", resto: r })} className={ghostBtn}>🗑 Supprimer</button>
          )}
        </div>
      )}
    </li>
  );
}

function RestoreButton({ r, busy, onRestored }: { r: SuperResto; busy: boolean; onRestored: () => void }) {
  const [working, setWorking] = useState(false);
  return (
    <button
      type="button"
      disabled={busy || working}
      onClick={async () => {
        setWorking(true);
        try {
          await restoreResto(r.id);
          showToast("♻️ Resto restauré", r.nom);
          onRestored();
        } catch (e) {
          showToast("Impossible", e instanceof Error ? e.message : "Réessaie.");
        }
        setWorking(false);
      }}
      className={ghostBtn}
    >
      ♻️ Restaurer
    </button>
  );
}

/** Tous les restos de la plateforme : créer, régler, suspendre, mettre à la corbeille, restaurer, supprimer pour de bon. */
export default function SuperRestosPage() {
  const [list, setList] = useState<SuperResto[] | null>(null);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    fetchRestos().then(
      (l) => alive && (setList(l), setError("")),
      (e) => alive && setError(e instanceof Error ? e.message : "Impossible de charger."),
    );
    return () => {
      alive = false;
    };
  }, [version]);

  async function newCode(r: SuperResto) {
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

  if (!list) {
    if (error) return <div className="pt-6 text-center"><p className="text-xl font-extrabold">Oups 😬</p><p className="mt-2 text-sm text-mute">{error}</p></div>;
    return <Skeleton />;
  }
  const live = list.filter((r) => r.statut !== "corbeille");
  const trash = list.filter((r) => r.statut === "corbeille");
  return (
    <>
      <Header title="Les restos" />
      <div className="space-y-4">
        {fresh && <FreshCode fresh={fresh} onClose={() => setFresh(null)} />}
        <ErrorLine text={error} />
        <Section title={`Restos (${live.length})`}>
          <ul className="space-y-3">
            {live.map((r) => (
              <RestoCard key={r.id} r={r} busy={busy} onAction={setAction} onCode={(x) => void newCode(x)} onRestored={reload} />
            ))}
          </ul>
        </Section>
        <NewRestoForm
          takenSlugs={list.map((r) => r.slug)}
          create={createRestoSuper}
          onCreated={(f) => {
            setFresh(f);
            reload();
          }}
        />
        {trash.length > 0 && (
          <Section id="corbeille" title={`Corbeille (${trash.length})`} hint="Ces restos sont éteints. Restaure-les, ou supprime-les pour de bon en recopiant leur nom.">
            <ul className="space-y-3">
              {trash.map((r) => (
                <RestoCard key={r.id} r={r} busy={busy} onAction={setAction} onCode={() => undefined} onRestored={reload} />
              ))}
            </ul>
          </Section>
        )}
      </div>
      {action && (
        <ConfirmSheet
          action={action}
          onClose={() => setAction(null)}
          onDone={(msg) => {
            showToast(`✅ ${msg}`, action.resto.nom);
            reload();
          }}
        />
      )}
    </>
  );
}
