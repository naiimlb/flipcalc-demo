"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { AlarmClock, Ban, Bell, Check, ChevronLeft, ClipboardList, FlaskConical, Hand, Inbox, Pencil, SearchX, Undo2 } from "lucide-react";
import { IntInput } from "@/components/NumInput";
import { Alert, Badge, Button, ButtonLink, Card, Chip, EmptyState, Input, inputClass } from "@/components/ui";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { shiftOver } from "@/lib/bilan";
import { doneKey } from "@/lib/db-map";
import { claimedByOther, dateKey, formatServiceDate, frequencyLabel, parseDateKey, serviceDate, TEAM_LABEL, timeLabel, visiblePlan , serviceConfig } from "@/lib/service";
import { occAct } from "@/lib/sharing";
import { planningOf, refreshStore, useAppState } from "@/lib/store";
import { abandonTask, declineTask, setTaskDone } from "@/lib/task-actions";
import { showToast } from "@/lib/toast";
import { acceptedTransferKeys, HISTORY_LABEL, myStatus, respondTransfer, taskHistory, type HistoryItem, type MyStatus } from "@/lib/transfers";
import { isMine, OCC_LABEL, type OccStatus } from "@/lib/types";
import { describeTask } from "@/lib/describe";

const LATER = [10, 15, 30, 60];

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: serviceConfig().tz }).replace(":", "h");

function TaskDetail({ id }: { id: string }) {
  const state = useAppState();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get("j");
  const [mine, setMine] = useState<MyStatus | null>(null);
  const [history, setHistory] = useState<HistoryItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | "later" | "decline">(null);
  const [minutes, setMinutes] = useState(10);
  const [custom, setCustom] = useState(false);
  const [reason, setReason] = useState("");
  const seenFor = useRef<string | null>(null);
  const sheetClose = useRef<(() => void) | null>(null); // fermeture en douceur des feuilles (report, refus)

  // Journée de service du lien (celle de la notification) ; à défaut, la journée en cours.
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : dateKey(serviceDate(new Date()));
  // Une tâche de test (créée par le mode test) ne s'ouvre que depuis la section Test ou depuis sa notification.
  const task = state?.tasks.find((t) => t.id === id) ?? state?.testTasks.find((t) => t.id === id);
  const uid = state?.profile.id ?? "";
  const incoming = state?.transfers.find((t) => t.toUser === uid && t.taskId === id && t.targetDate === date);
  // Le responsable (créateur) gère ses tâches ET travaille aussi en salle : il agit dessus (Fait, Plus tard, Refuser…) quand
  // elles tombent dans SON planning ce jour-là. Sinon il les consulte seulement (résumé, modifier, suivi). Un caissier agit sur ce qu'il reçoit.
  const own = !!task && isMine(task, uid);
  const receivesToday = !!task && !!state && visiblePlan([task], parseDateKey(date), planningOf(state), acceptedTransferKeys(state.transfers, uid)).length > 0;
  const accepted = !!task && (own ? receivesToday : task.transferOnly ? incoming?.status === "accepted" : true);

  const reload = () => {
    void myStatus(id, date).then(setMine, () => undefined);
    void taskHistory(id, date).then(setHistory, () => undefined);
  };

  // Ouvrir la page = « signe de vie » : les relances s'arrêtent. La tâche reste « vue » tant que je n'ai pas choisi une action.
  useEffect(() => {
    if (!task || !accepted || seenFor.current === `${id}@${date}`) return;
    seenFor.current = `${id}@${date}`;
    void occAct(id, date, "seen").then(() => {
      void myStatus(id, date).then(setMine, () => undefined);
      void taskHistory(id, date).then(setHistory, () => undefined);
    });
  }, [task, accepted, id, date]);

  // Page ouverte depuis une invitation de transmission (pas encore acceptée), ou par le responsable : on charge l'historique.
  useEffect(() => {
    if (task && !accepted) void taskHistory(id, date).then(setHistory, () => undefined);
  }, [task, accepted, id, date]);

  if (!state) return <Skeleton />;
  if (!task) {
    return (
      <div className="max-w-[720px]">
        <EmptyState icon={SearchX} title="Tâche introuvable" text="Elle a peut-être été supprimée, ou ne te concerne plus d'après ton planning.">
          <ButtonLink href="/" variant="primary">Retour</ButtonLink>
        </EmptyState>
      </div>
    );
  }

  const key = doneKey(task.id, date);
  const done = !!state.done[key];
  const holder = claimedByOther(state.claims, key, uid);
  const over = shiftOver(new Date(), parseDateKey(date), planningOf(state), state.settings.handover);
  const outcome = state.outcomes[key]?.status;
  const base: Exclude<OccStatus, "missed"> = outcome ?? mine?.status ?? "todo";
  const status: OccStatus = done ? "done" : base === "todo" && over ? "missed" : base;
  const closed = status === "declined" || status === "abandoned" || status === "handed";
  const sender = incoming?.fromPrenom ?? null;

  async function later() {
    setBusy(true);
    const r = await occAct(id, date, "postpone", minutes);
    setBusy(false);
    if (!r.ok) return "takenBy" in r ? undefined : showToast(r.title, r.body);
    if (sheetClose.current) sheetClose.current();
    else setPanel(null);
    setInfo(`Reporté : je te rappelle dans ${minutes} min.`);
    reload();
  }

  async function decline() {
    setBusy(true);
    const ok = await declineTask(task!, date, reason);
    setBusy(false);
    if (!ok) return;
    if (sheetClose.current) sheetClose.current();
    else setPanel(null);
    setReason("");
    setInfo(`Refusée. ${sender ?? "Le responsable"} est prévenu.`);
    reload();
  }

  async function take() {
    setBusy(true);
    const r = await occAct(id, date, "taken");
    setBusy(false);
    if (!r.ok) {
      if ("takenBy" in r) showToast(`${r.takenBy} s'en occupe déjà`, "Tu n'as plus rien à faire pour cette tâche.");
      await refreshStore(true);
      return;
    }
    setInfo("Tu t'en occupes. Tes collègues sont prévenus.");
    await refreshStore(true);
    reload();
  }

  async function finish() {
    setBusy(true);
    const ok = await setTaskDone(task!, date, !done);
    setBusy(false);
    if (ok) {
      setInfo(done ? null : "Fait, bien joué !");
      reload();
    }
  }

  async function reopen() {
    setBusy(true);
    const r = await occAct(id, date, "reopen");
    setBusy(false);
    if (!r.ok) return "takenBy" in r ? undefined : showToast(r.title, r.body);
    setInfo("Tu as repris la tâche.");
    await refreshStore(true);
    reload();
  }

  async function abandon() {
    if (!window.confirm(`Laisser tomber « ${task!.title} » ? Elle reste dans l'historique.`)) return;
    setBusy(true);
    const ok = await abandonTask(task!, date);
    setBusy(false);
    if (ok) {
      setInfo("Abandonnée. Elle reste dans l'historique.");
      reload();
    }
  }

  async function answerTransfer(accept: boolean) {
    if (!incoming) return;
    setBusy(true);
    const r = await respondTransfer(incoming.id, accept);
    setBusy(false);
    if (!r.ok) {
      showToast(r.takenBy ? `${r.takenBy} l'a déjà prise` : "Plus disponible", r.takenBy ? "Un collègue de l'équipe a accepté avant toi." : "Cette transmission n'est plus en attente.");
      return;
    }
    if (accept) setInfo("Tâche acceptée. Elle est dans ton planning.");
    else router.push("/");
  }

  const dayLabel = formatServiceDate(parseDateKey(date));
  const statusLine =
    status === "postponed" && mine?.postponedUntil
      ? `Reportée : rappel à ${hhmm(mine.postponedUntil)}`
      : status === "declined"
        ? `Refusée${(state.outcomes[key]?.reason ?? mine?.reason) ? ` : ${state.outcomes[key]?.reason ?? mine?.reason}` : ""}`
        : status === "handed"
          ? `Transmise à ${mine?.handedTo ?? "la prochaine équipe"}`
          : status === "abandoned"
            ? "Abandonnée : gardée dans l'historique"
            : status === "missed"
              ? "Non faite : la fin de ton équipe est passée"
              : OCC_LABEL[status];

  const bigBtn = "!min-h-14 w-full";
  const statusTone = status === "done" ? "ok" : status === "missed" || status === "declined" || status === "abandoned" ? "danger" : status === "postponed" ? "warn" : "neutral";
  return (
    <article className="max-w-[720px] pb-6">
      <Link href="/" className="mb-3 inline-flex min-h-11 items-center gap-1 text-small font-medium text-muted hover:text-fg"><ChevronLeft aria-hidden size={16} strokeWidth={1.5} />Retour</Link>

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <span className="tnum text-display font-semibold text-fg">{timeLabel(task)}</span>
          {task.isTest && <Badge tone="accent"><FlaskConical size={12} strokeWidth={1.5} aria-hidden /> Test</Badge>}
          {task.transferOnly && incoming && <Badge tone="accent"><Inbox size={12} strokeWidth={1.5} aria-hidden /> Transmise par {incoming.fromPrenom}</Badge>}
        </div>
        <h1 className="mt-1 text-title font-semibold text-fg">{task.title}</h1>
        {task.note && <p className="mt-2 text-body text-muted">{task.note}</p>}
        <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-small text-muted">
          <span>{task.category}</span><span aria-hidden>·</span><span>{TEAM_LABEL[task.team]}</span><span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1"><Bell aria-hidden size={13} strokeWidth={1.5} />{frequencyLabel(task)}</span>
        </p>
        <p className="mt-1 text-small text-subtle">
          Journée du {dayLabel} ·{" "}
          {task.transferOnly ? `transmise par ${incoming?.fromPrenom ?? "un collègue"}` : own ? "créée par toi" : "de la part du responsable"}
        </p>
        {accepted && (
          <p className="mt-3" data-status={status}>
            <Badge tone={statusTone}>{status === "done" && <Check size={12} strokeWidth={2} aria-hidden />}{statusLine}</Badge>
          </p>
        )}
      </Card>

      {task.transferOnly && incoming?.status === "pending" && (
        <div className="mt-4 rounded-card border border-accent/40 bg-accent-soft p-4" role="status">
          <p className="text-body font-medium text-fg">{incoming.fromPrenom} t&apos;a transmis cette tâche{incoming.wholeTeam ? " (à toute l'équipe)" : ""}.</p>
          {incoming.message && <p className="mt-1 text-body text-muted">« {incoming.message} »</p>}
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button variant="primary" disabled={busy} onClick={() => answerTransfer(true)}>Accepter</Button>
            <Button disabled={busy} onClick={() => answerTransfer(false)}>Refuser</Button>
          </div>
        </div>
      )}
      {task.transferOnly && incoming && incoming.status !== "pending" && incoming.status !== "accepted" && (
        <div className="mt-4">
          <Alert>{incoming.status === "closed" ? "Un collègue de l'équipe l'a prise." : incoming.status === "declined" ? "Tu as refusé cette transmission." : "Cette transmission a expiré."}</Alert>
        </div>
      )}

      {own && (
        <section aria-label="Résumé" className="mt-4 space-y-3">
          <p role="status" className="rounded-control border border-hairline bg-surface-2 px-3 py-2.5 text-small text-muted">{describeTask(task, undefined)}</p>
          <div className="grid grid-cols-2 gap-3">
            <ButtonLink href={`/tache/${task.id}`} icon={Pencil}>Modifier</ButtonLink>
            <ButtonLink href={`/suivi?j=${date}`} icon={ClipboardList}>Suivi</ButtonLink>
          </div>
        </section>
      )}

      {accepted && (
        <>
          {holder && (
            <div className="mt-4">
              <Alert>{holder.prenom} s&apos;en occupe. Tu n&apos;as plus rien à faire, tes rappels sont arrêtés.</Alert>
            </div>
          )}
          {info && <div className="mt-4"><Alert tone="ok">{info}</Alert></div>}

          {closed ? (
            <div className="mt-4 space-y-3">
              {status !== "handed" && <Button disabled={busy} onClick={reopen} icon={Undo2} className={bigBtn}>Reprendre la tâche</Button>}
              {status === "handed" && <Alert>Elle a été transmise : si personne ne la prend, elle te revient et tu es prévenu.</Alert>}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <Button variant={done ? "secondary" : "primary"} disabled={busy || !!holder} onClick={finish} icon={done ? Undo2 : Check} className={bigBtn}>
                {done ? "Remettre à faire" : "Fait"}
              </Button>
              <Button disabled={busy || done || !!holder} aria-expanded={panel === "later"} onClick={() => setPanel(panel === "later" ? null : "later")} icon={AlarmClock} className={bigBtn}>
                Rappelle-moi plus tard
              </Button>
              {panel === "later" && (
                <Sheet label="Rappelle-moi plus tard" onClose={() => setPanel(null)} closeRef={sheetClose}>
                  <p className="mb-2 text-body font-medium text-fg">Dans combien de temps ?</p>
                  <div className="flex flex-wrap gap-2">
                    {LATER.map((m) => (
                      <Chip key={m} on={!custom && minutes === m} onClick={() => (setCustom(false), setMinutes(m))}>{m} min</Chip>
                    ))}
                    <Chip on={custom} onClick={() => setCustom(true)}>Autre</Chip>
                  </div>
                  {custom && (
                    <div className="mt-3 flex items-center gap-2">
                      <IntInput aria-label="Nombre de minutes avant le rappel" value={minutes} max={720} onChange={setMinutes} placeholder="20" className={`${inputClass} !w-24 text-center tnum`} />
                      <span className="text-body text-muted">minutes (1 à 720)</span>
                    </div>
                  )}
                  <Button variant="primary" full disabled={busy || minutes < 1} onClick={later} className="mt-3">
                    Me rappeler dans {minutes || "…"} min
                  </Button>
                  <p className="mt-2 text-small text-subtle">Pendant ce délai, plus de relance automatique.</p>
                  <Button full onClick={() => sheetClose.current?.()} className="mt-2">Annuler</Button>
                </Sheet>
              )}
              <Button variant="danger" disabled={busy || done} aria-expanded={panel === "decline"} onClick={() => setPanel(panel === "decline" ? null : "decline")} icon={Ban} className={bigBtn}>
                Refuser
              </Button>
              {panel === "decline" && (
                <Sheet label="Refuser la tâche" onClose={() => setPanel(null)} closeRef={sheetClose}>
                  <p className="text-body font-medium text-fg">Tu ne feras pas cette tâche ?</p>
                  <p className="mt-0.5 text-small text-muted">{sender ?? "Le responsable"} sera prévenu.</p>
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={140} placeholder="Pourquoi ? (facultatif)" aria-label="Motif du refus" className="mt-3" />
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <Button variant="primary" disabled={busy} onClick={decline}>Oui, refuser</Button>
                    <Button onClick={() => sheetClose.current?.()}>Annuler</Button>
                  </div>
                </Sheet>
              )}
              {task.shareMode === "one" && (
                <Button full disabled={busy || done || !!holder} onClick={take} icon={Hand}>Je m&apos;en occupe</Button>
              )}
              {(status === "missed" || over) && !done && (
                <ButtonLink href={`/bilan?j=${date}`} full icon={ClipboardList}>Voir le bilan du service</ButtonLink>
              )}
              {!done && (
                <button type="button" disabled={busy} onClick={abandon} className="min-h-11 w-full text-small text-muted underline underline-offset-4 hover:text-fg">Laisser tomber cette tâche</button>
              )}
            </div>
          )}

          {task.shareMode === "one" && <p className="mt-6 text-center text-small text-subtle">Un seul s&apos;en occupe : le premier qui appuie sur « Je m&apos;en occupe » la prend pour tous.</p>}
        </>
      )}

      {history && history.length > 0 && (
        <details className="mt-6 rounded-card border border-hairline bg-surface p-4">
          <summary className="min-h-11 cursor-pointer content-center text-small font-medium text-fg">Historique ({history.length})</summary>
          <ul className="mt-2 divide-y divide-hairline">
            {history.map((h, i) => (
              <li key={i} className="py-2 text-small text-muted">
                <span className="tnum font-medium text-fg">{hhmm(h.at)}</span>{" "}
                <span className="font-medium text-fg">{h.who ?? h.concerned ?? "Quelqu'un"}</span> {HISTORY_LABEL[h.action] ?? h.action}
                {h.detail ? <span className="text-subtle"> · {h.detail}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

export default function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<Skeleton />}>
      <TaskDetail id={id} />
    </Suspense>
  );
}
