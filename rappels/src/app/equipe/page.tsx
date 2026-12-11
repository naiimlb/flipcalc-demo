"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Undo2, Users } from "lucide-react";
import { PlanChoice } from "@/components/planning/PlanChoice";
import { PLAN_CELL, PLAN_ICON, PLAN_WORD } from "@/components/planning/planStyle";
import { Sheet } from "@/components/Sheet";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Icon, IconButton, PageHeader } from "@/components/ui";
import { correctPlanDay, fetchPlanningHistory, fetchTeamPlanning, type PlanHistoryItem, type TeamPlanCell } from "@/lib/manager-data";
import { addDays, dateKey, DAY_SHORT, parseDateKey, serviceDate, weekdayIndex, type PlanLetter, serviceConfig } from "@/lib/service";
import { useAppState } from "@/lib/store";
import { showToast } from "@/lib/toast";

const short = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(",", " à");
const GRID = "md:grid-cols-[160px_repeat(7,minmax(0,1fr))]";

/** Planning de toute l'équipe (responsable) : qui est de Jour, de Soir ou de Repos, ce qui n'est pas rempli, corrections, historique. */
function TeamPlanning() {
  const me = useAppState()?.profile.id;
  const mondayOf = () => {
    const t = serviceDate(new Date());
    return dateKey(addDays(t, -weekdayIndex(t))); // lundi de cette semaine
  };
  const [start, setStart] = useState(mondayOf);
  const [cells, setCells] = useState<TeamPlanCell[] | null>(null);
  const [history, setHistory] = useState<PlanHistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [edit, setEdit] = useState<{ userId: string; prenom: string; date: string; isException: boolean; current: PlanLetter | null } | null>(null);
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
      showToast("Planning corrigé", `${edit.prenom} · ${short(edit.date)}`);
      if (sheetClose.current) sheetClose.current();
      else setEdit(null);
      setTick((n) => n + 1);
    } catch {
      showToast(navigator.onLine ? "Pas enregistré" : "Pas de réseau", navigator.onLine ? "Impossible d'enregistrer. Réessaie." : "Pas de réseau : réessaie dans un instant.");
    }
    setBusy(false);
  }

  return (
    <>
      <PageHeader title="Planning équipe" subtitle="Chaque caissier remplit son planning. Les cases en pointillés ne sont pas remplies : sans planning, un caissier ne reçoit aucune tâche." />

      <div className="mb-4 flex items-center justify-between gap-2">
        <IconButton icon={ChevronLeft} label="Semaine précédente" onClick={() => setStart(dateKey(addDays(parseDateKey(start), -7)))} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          <p className="text-body font-medium text-fg">Semaine du {short(start)}</p>
          {start !== mondayOf() && <Button variant="secondary" icon={CalendarDays} onClick={() => setStart(mondayOf())}>Aujourd&apos;hui</Button>}
        </div>
        <IconButton icon={ChevronRight} label="Semaine suivante" onClick={() => setStart(dateKey(addDays(parseDateKey(start), 7)))} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {failed && !cells ? (
            <Alert tone="danger">Impossible de charger le planning. Vérifie ta connexion.</Alert>
          ) : !cells ? (
            <Skeleton />
          ) : people.length === 0 ? (
            <EmptyState icon={Users} title="Aucun caissier pour l'instant" text="Ils apparaissent ici dès qu'ils ont créé leur compte avec le code d'équipe." />
          ) : (
            <ul className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">
              <li aria-hidden className={`hidden gap-2 bg-surface-2 px-4 py-2 md:grid ${GRID}`}>
                <span className="text-caption font-medium text-subtle">Personne</span>
                {days.map((d, i) => (
                  <span key={d} className={`text-center text-caption font-medium ${d === todayKey ? "text-accent-ink" : "text-subtle"}`}>{DAY_SHORT[i]} <span className="tnum">{short(d)}</span></span>
                ))}
              </li>
              {people.map(([uid, prenom]) => {
                const row = days.map((d) => cell(uid, d));
                const unfilled = row.every((c) => !c?.team);
                return (
                  <li key={uid} className={`grid gap-2 p-3 md:items-center md:px-4 ${GRID}`}>
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-body font-medium text-fg">{prenom}{uid === me ? " (toi)" : ""}</span>
                      {unfilled && <Badge tone="warn">Pas rempli</Badge>}
                    </p>
                    <div className="grid grid-cols-7 gap-1 md:contents" role="group" aria-label={`Planning de ${prenom}`}>
                      {days.map((d, i) => {
                        const c = row[i];
                        const letter = c?.team ?? null;
                        return (
                          <button
                            key={d}
                            type="button"
                            aria-label={`${prenom}, ${DAY_SHORT[i]} ${short(d)} : ${letter ? PLAN_WORD[letter] : "pas rempli"}. Corriger`}
                            onClick={() => setEdit({ userId: uid, prenom, date: d, isException: !!c?.isException, current: letter })}
                            className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-control border text-center transition-colors md:min-h-11 md:flex-row md:gap-1.5 ${PLAN_CELL[letter ?? "-"]} ${d === todayKey ? "ring-1 ring-accent" : ""}`}
                          >
                            <span className="text-caption opacity-80 md:hidden">{DAY_SHORT[i]}</span>
                            <span className="flex items-center gap-1 text-small font-semibold">
                              {letter ? <Icon icon={PLAN_ICON[letter]} size={14} /> : null}
                              {letter ?? "?"}
                            </span>
                            {c?.isException && <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-accent" />}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-caption text-subtle">J = Jour · S = Soir · R = Repos · ? = pas rempli · point = exception pour ce jour. Touche une case pour la corriger.</p>
        </div>

        <Card as="section" aria-label="Historique des changements">
          <CardHeader title="Historique des changements" />
          {!history ? null : history.length === 0 ? (
            <p className="text-small text-muted">Aucun changement pour l&apos;instant.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {history.map((h) => (
                <li key={h.id} className="py-2.5 text-small leading-snug first:pt-0 last:pb-0">
                  <span className="font-medium text-fg">{h.prenom}</span>{" "}
                  <span className="text-muted">{h.date ? `· ${short(h.date)}` : h.dow !== null ? `· chaque ${DAY_SHORT[h.dow]?.toLowerCase()}` : ""} : {h.before ? PLAN_WORD[h.before] : "pas rempli"} →</span>{" "}
                  <span className="font-medium text-accent-ink">{h.after ? PLAN_WORD[h.after] : "pas rempli"}</span>
                  <span className="block text-caption text-subtle">par {h.actor ?? "le système"} · {when(h.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {edit && (
        <Sheet label={`Corriger le planning de ${edit.prenom}`} onClose={() => setEdit(null)} closeRef={sheetClose}>
          <p className="text-heading font-semibold text-fg">{edit.prenom} · {short(edit.date)}</p>
          <div className="mt-3">
            <PlanChoice value={edit.current} onPick={(l) => void apply(l)} label={`Équipe de ${edit.prenom}`} disabled={busy} />
          </div>
          {edit.isException && (
            <Button variant="secondary" icon={Undo2} full disabled={busy} onClick={() => void apply(null)} className="mt-3">Retirer l&apos;exception (reprendre la semaine type)</Button>
          )}
          <Button variant="ghost" full onClick={() => sheetClose.current?.()} className="mt-2">Annuler</Button>
        </Sheet>
      )}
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
