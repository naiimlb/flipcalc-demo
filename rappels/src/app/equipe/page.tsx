"use client";

import { useEffect, useRef, useState } from "react";
import { Header } from "@/components/Header";
import { Sheet } from "@/components/Sheet";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { correctPlanDay, fetchPlanningHistory, fetchTeamPlanning, type PlanHistoryItem, type TeamPlanCell } from "@/lib/manager-data";
import { addDays, dateKey, DAY_SHORT, parseDateKey, serviceDate, weekdayIndex, type PlanLetter , serviceConfig } from "@/lib/service";
import { useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";

const LABEL: Record<PlanLetter, string> = { J: "☀️ Jour", S: "🌙 Soir", R: "😴 Repos" };
const WORD: Record<PlanLetter, string> = { J: "Jour", S: "Soir", R: "Repos" };
const CELL: Record<PlanLetter | "-", string> = { J: "bg-ink text-white", S: "bg-ink text-white", R: "bg-line text-mute", "-": "border-2 border-dashed border-pink bg-pink-soft text-pink-deep" };
const short = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(",", " à");

/** Planning de toute l'équipe (responsable) : qui est de Jour, de Soir ou de Repos, ce qui n'est pas rempli, corrections, historique. */
function TeamPlanning() {
  const me = useAppState()?.profile.id;
  const [start, setStart] = useState(() => {
    const t = serviceDate(new Date());
    return dateKey(addDays(t, -weekdayIndex(t))); // lundi de cette semaine
  });
  const [cells, setCells] = useState<TeamPlanCell[] | null>(null);
  const [history, setHistory] = useState<PlanHistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [edit, setEdit] = useState<{ userId: string; prenom: string; date: string; isException: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const sheetClose = useRef<(() => void) | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([fetchTeamPlanning(start, 7), fetchPlanningHistory(null, 40)]).then(
      ([c, h]) => {
        if (!alive) return;
        setCells(c);
        setHistory(h);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [start, tick]);

  const days = Array.from({ length: 7 }, (_, i) => dateKey(addDays(parseDateKey(start), i)));
  const people = [...new Map((cells ?? []).map((c) => [c.userId, c.prenom])).entries()];
  const cell = (u: string, d: string) => cells?.find((c) => c.userId === u && c.date === d);
  const todayKey = dateKey(serviceDate(new Date()));

  async function apply(team: PlanLetter | null) {
    if (!edit) return;
    setBusy(true);
    try {
      await correctPlanDay(edit.userId, edit.date, team);
      showToast("✅ Planning corrigé", `${edit.prenom} · ${short(edit.date)}`);
      if (sheetClose.current) sheetClose.current();
      else setEdit(null);
      setTick((n) => n + 1);
    } catch {
      showToast(navigator.onLine ? "⚠️ Pas enregistré" : "📡 Pas de réseau", navigator.onLine ? "Impossible d'enregistrer. Réessaie." : "Pas de réseau : réessaie dans un instant.");
    }
    setBusy(false);
  }

  const nav = "flex size-12 items-center justify-center rounded-full bg-white text-xl font-extrabold shadow-card";
  return (
    <>
      <Header title="Planning équipe" />
      <p className="-mt-2 mb-4 text-sm font-medium text-mute">Chaque caissier remplit son planning. Les cases en rose ne sont pas remplies : sans planning, un caissier ne reçoit aucune tâche.</p>

      <div className="mb-4 flex items-center justify-between gap-2">
        <button type="button" aria-label="Semaine précédente" className={nav} onClick={() => setStart(dateKey(addDays(parseDateKey(start), -7)))}>‹</button>
        <p className="text-center text-[15px] font-extrabold">Semaine du {short(start)}</p>
        <button type="button" aria-label="Semaine suivante" className={nav} onClick={() => setStart(dateKey(addDays(parseDateKey(start), 7)))}>›</button>
      </div>

      {failed && !cells ? (
        <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">Impossible de charger le planning. Vérifie ta connexion.</p>
      ) : !cells ? (
        <Skeleton />
      ) : people.length === 0 ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-card">
          <p className="text-lg font-extrabold">Aucun caissier pour l&apos;instant</p>
          <p className="mt-1 text-sm text-mute">Ils apparaissent ici dès qu&apos;ils ont créé leur compte avec le code d&apos;équipe.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {people.map(([uid, prenom]) => {
            const row = days.map((d) => cell(uid, d));
            const unfilled = row.every((c) => !c?.team);
            return (
              <li key={uid} className={`rounded-3xl p-3 shadow-card ${unfilled ? "bg-pink-soft" : "bg-white"}`}>
                <p className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-lg font-extrabold">{prenom}{uid === me ? " (toi)" : ""}</span>
                  {unfilled && <span className="rounded-full bg-pink px-2.5 py-0.5 text-[11px] font-extrabold text-white">Pas rempli</span>}
                </p>
                <div className="grid grid-cols-7 gap-1" role="group" aria-label={`Planning de ${prenom}`}>
                  {days.map((d, i) => {
                    const c = row[i];
                    const letter = c?.team ?? null;
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-label={`${prenom}, ${DAY_SHORT[i]} ${short(d)} : ${letter ? WORD[letter] : "pas rempli"}. Corriger`}
                        onClick={() => setEdit({ userId: uid, prenom, date: d, isException: !!c?.isException })}
                        className={`flex min-h-14 flex-col items-center justify-center rounded-xl text-center ${CELL[letter ?? "-"]} ${d === todayKey ? "ring-2 ring-pink" : ""}`}
                      >
                        <span className="text-[10px] font-bold opacity-80">{DAY_SHORT[i]}</span>
                        <span className="text-sm font-extrabold">{letter ?? "?"}{c?.isException ? "•" : ""}</span>
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-xs text-mute">J = Jour · S = Soir · R = Repos · ? = pas rempli · • = exception pour ce jour. Touche une case pour la corriger.</p>

      {edit && (
        <Sheet label={`Corriger le planning de ${edit.prenom}`} onClose={() => setEdit(null)} closeRef={sheetClose}>
          <p className="text-lg font-extrabold">{edit.prenom} · {short(edit.date)}</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {(["J", "S", "R"] as PlanLetter[]).map((l) => (
              <button key={l} type="button" disabled={busy} onClick={() => apply(l)} className="min-h-12 rounded-2xl border-2 border-line bg-white text-sm font-bold disabled:opacity-50">{LABEL[l]}</button>
            ))}
          </div>
          {edit.isException && (
            <button type="button" disabled={busy} onClick={() => apply(null)} className="mt-3 min-h-12 w-full rounded-2xl border-2 border-line bg-white text-sm font-bold disabled:opacity-50">↩️ Retirer l&apos;exception (reprendre la semaine type)</button>
          )}
          <button type="button" onClick={() => sheetClose.current?.()} className="mt-3 min-h-12 w-full rounded-full bg-ink text-sm font-extrabold text-white">Annuler</button>
        </Sheet>
      )}

      <section aria-label="Historique des changements" className="mt-8">
        <h2 className="h-street mb-2 text-xl">Historique des changements</h2>
        {!history ? null : history.length === 0 ? (
          <p className="rounded-2xl bg-white p-4 text-sm text-mute shadow-card">Aucun changement pour l&apos;instant.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((h) => (
              <li key={h.id} className="rounded-2xl bg-white p-3 text-[14px] leading-snug shadow-card">
                <span className="font-extrabold">{h.prenom}</span>{" "}
                {h.date ? `· ${short(h.date)}` : h.dow !== null ? `· chaque ${DAY_SHORT[h.dow]?.toLowerCase()}` : ""} : {h.before ? WORD[h.before] : "pas rempli"} → <span className="font-extrabold text-pink-deep">{h.after ? WORD[h.after] : "pas rempli"}</span>
                <span className="block text-xs text-mute">par {h.actor ?? "le système"} · {when(h.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function TeamPage() {
  return (
    <ManagerOnly>
      <TeamPlanning />
    </ManagerOnly>
  );
}
