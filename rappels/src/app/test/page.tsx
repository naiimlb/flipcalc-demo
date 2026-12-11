"use client";

import { Bug, Check, CheckCheck, ClipboardCopy, FastForward, Lock, Play, RefreshCw, Search, Send, Square, Trash2, Eraser, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { IntInput } from "@/components/NumInput";
import { Alert, Badge, Button, ButtonLink, Card, EmptyState, Input, PageHeader, inputClass } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { useAppState } from "@/lib/store";
import { dateKey, serviceDate, timeLabel , serviceConfig } from "@/lib/service";
import { showToast } from "@/lib/toast";
import { pushTest } from "@/lib/testmode/api";
import { msToParisLocal, parisLocalToMs, readSimulated, setSimulated, testNow } from "@/lib/testmode/clock";
import { loadDiagnostics, type Diag, type Status } from "@/lib/testmode/diagnostics";
import { simulationItems, testMissions } from "@/lib/testmode/suite-missions";
import { buildReport, runAll, runOne, TESTS } from "@/lib/testmode/runner";
import type { Task } from "@/lib/types";
import type { Ctx, TestResult } from "@/lib/testmode/types";
import { appVersion, lastTechError } from "@/lib/error-journal";
import { techReport } from "@/lib/sync-errors";

type Anomaly = { id: number; at: string; prenom: string | null; kind: string; detail: string | null; is_test: boolean };
type Settings = { accel: number; step: number; push: boolean };
const SETTINGS_KEY = "hb-test-settings";
const h2 = "mb-3 text-heading font-semibold text-fg";
const DOT = { ok: "bg-ok", warn: "bg-warn", ko: "bg-danger" } as const;
const pill = `${inputClass} !w-24 text-center tnum`;

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<Settings> | null;
    return { accel: Math.min(600, Math.max(1, s?.accel ?? 30)), step: Math.min(120, Math.max(5, s?.step ?? 20)), push: s?.push === true };
  } catch {
    return { accel: 30, step: 20, push: false };
  }
}

export default function TestPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  if (state.profile.role !== "responsable") {
    return (
      <div className="max-w-[720px]">
        <EmptyState icon={Lock} title="Accès refusé" text="Le mode test est réservé au responsable.">
          <ButtonLink href="/" variant="primary">Retour</ButtonLink>
        </EmptyState>
      </div>
    );
  }
  return <TestMode uid={state.profile.id} prenom={state.profile.prenom} testTasks={state.testTasks} />;
}

function TestMode({ uid, prenom, testTasks }: { uid: string; prenom: string; testTasks: Task[] }) {
  const sb = useMemo(() => getSupabase(), []);
  const [diag, setDiag] = useState<Diag[] | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);
  const [results, setResults] = useState<Record<string, TestResult | "running">>({});
  const [says, setSays] = useState<Record<string, string>>({});
  // Cette page n'est jamais rendue côté serveur (elle attend la session) : on peut lire le stockage local tout de suite.
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [clock, setClockState] = useState<number | null>(readSimulated);
  const [clockInput, setClockInput] = useState(() => msToParisLocal(readSimulated() ?? Date.now()));
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState("");
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignoré */
    }
  }, [settings]);

  const refresh = useCallback(
    () =>
      Promise.all([loadDiagnostics(sb), sb.rpc("test_anomalies", { p_limit: 100 })]).then(([d, a]) => {
        setDiag(d.items);
        setStatus(d.status);
        setAnomalies((a.data as Anomaly[]) ?? []);
      }),
    [sb],
  );

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  const makeCtx = (id: string): Ctx => ({
    sb,
    uid,
    prenom,
    now: testNow,
    accelSeconds: settings.accel,
    stepSeconds: settings.step,
    pushToDevice: settings.push,
    testUser: status?.test_user ?? null,
    push: (target, items) => pushTest(sb, target, items),
    say: (text) => setSays((s) => ({ ...s, [id]: text })),
  });

  // Missions (tests) : un rappel de test, une simulation accélérée « toutes les 30 min », et la vérification « rien d'autre qu'un rappel ».
  const [mSay, setMSay] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [isolation, setIsolation] = useState<{ ok: boolean; text: string } | null>(null);
  const stopSim = useRef(false);

  async function sendMissionTest(target: "self" | "test") {
    setMSay("Envoi…");
    const r = await pushTest(sb, target, [{ title: "Tour de table", body: "Passe voir chaque table. Ceci est un test.", url: "/mission/test", tag: "mission:test" }]);
    setMSay(r.ok ? `Rappel de mission envoyé (${r.sent} appareil${(r.sent ?? 0) > 1 ? "s" : ""}). Touche-le : une page avec un seul bouton « OK » s'ouvre.` : (r.error ?? "Aucun envoi."));
  }
  async function simulateMission() {
    const items = simulationItems(undefined, "jour", serviceConfig().handover);
    stopSim.current = false;
    setSimulating(true);
    for (const [i, it] of items.entries()) {
      if (stopSim.current) break;
      setMSay(`Rappel ${i + 1}/${items.length} · il est ${it.time} (simulé)`);
      const r = await pushTest(sb, "self", [{ title: it.title, body: `${it.time} · ${it.body}`, url: "/mission/test", tag: `mission:test:${i}` }]);
      if (!r.ok) {
        setMSay(r.error ?? "Envoi impossible.");
        break;
      }
      if (i < items.length - 1) await new Promise((res) => setTimeout(res, Math.max(3, settings.step) * 1000));
    }
    setSimulating(false);
    if (!stopSim.current) setMSay((t) => `${t} · terminé.`);
  }
  async function checkMissions() {
    setIsolation(null);
    const r = await testMissions(makeCtx("missions"));
    setIsolation({ ok: r.status === "ok", text: r.detail });
  }

  async function runTest(id: string) {
    const def = TESTS.find((t) => t.id === id)!;
    setResults((r) => ({ ...r, [id]: "running" }));
    setSays((s) => ({ ...s, [id]: "" }));
    const r = await runOne(def, makeCtx(id));
    setResults((x) => ({ ...x, [id]: r }));
    void refresh();
  }

  async function runEverything() {
    setRunning(true);
    setReport("");
    setResults({});
    const all = await runAll(makeCtx("all"), (id, r) => setResults((x) => ({ ...x, [id]: r })));
    await refresh();
    const { data } = await sb.rpc("test_anomalies", { p_limit: 100 });
    setRunning(false);
    setReport(
      buildReport({
        who: prenom,
        nowIso: new Date().toISOString(),
        diagnostics: diag ?? [],
        results: all,
        anomalies: (data as Anomaly[]) ?? [],
        clock: clock ? msToParisLocal(clock).replace("T", " ") : null,
      }),
    );
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast("Copié", `${what} est dans le presse-papiers.`);
    } catch {
      showToast("Copie impossible", "Sélectionne le texte et copie-le à la main.");
    }
  }

  /** Copie la dernière erreur d'enregistrement (cet appareil d'abord, sinon le journal) pour la coller dans la conversation. */
  async function copyLastError() {
    const local = lastTechError();
    if (local) return copy(techReport(local, { prenom, appVersion: appVersion() }), "La dernière erreur technique");
    const fromJournal = anomalies.find((a) => a.kind.startsWith("app_"));
    if (fromJournal) return copy(`ERREUR D'ENREGISTREMENT (journal)\n${new Date(fromJournal.at).toLocaleString("fr-FR", { timeZone: serviceConfig().tz })} · ${fromJournal.prenom ?? "—"} · ${fromJournal.kind}\n${fromJournal.detail ?? ""}\nVersion : ${appVersion()}`, "La dernière erreur technique");
    showToast("Aucune erreur", "Aucune erreur d'enregistrement n'a été notée sur cet appareil.");
  }

  async function designate(clear = false) {
    if (!clear && !window.confirm("Ce compte recevra les notifications de TEST et pourra voir les tâches de test. Tu confirmes que c'est bien ton compte de test ?")) return;
    setBusy(true);
    const { error } = await sb.rpc("test_set_account", { p_email: clear ? null : email.trim() });
    setBusy(false);
    if (error) return showToast("Compte non désigné", error.message);
    setEmail("");
    showToast(clear ? "Compte de test retiré" : "Compte de test désigné", clear ? "Plus aucun compte de test." : "Il peut maintenant recevoir les tâches de test.");
    void refresh();
  }

  async function cleanup() {
    if (!window.confirm("Supprimer toutes les tâches de test et leurs données (partages, historique, transmissions) ? Les vraies données ne sont pas touchées.")) return;
    setBusy(true);
    const { data, error } = await sb.rpc("test_cleanup");
    setBusy(false);
    if (error) return showToast("Nettoyage impossible", error.message);
    const r = data as { tasks: number; anomalies: number };
    showToast("Données de test supprimées", `${r.tasks} tâche${r.tasks > 1 ? "s" : ""} et ${r.anomalies} anomalie${r.anomalies > 1 ? "s" : ""} de test.`);
    setResults({});
    void refresh();
  }

  async function scan() {
    const { data, error } = await sb.rpc("test_scan");
    if (error) return showToast("Recherche impossible", error.message);
    const found = (data as unknown[]) ?? [];
    showToast(found.length ? `${found.length} incohérence${found.length > 1 ? "s" : ""}` : "Rien d'anormal", found.length ? "Elles sont dans le journal." : "Aucune incohérence dans les données.");
    void refresh();
  }

  async function clearJournal() {
    if (!window.confirm("Effacer tout le journal d'anomalies ?")) return;
    await sb.rpc("test_clear_anomalies");
    void refresh();
  }

  const applyClock = () => {
    const ms = parisLocalToMs(clockInput);
    if (ms === null) return showToast("Heure invalide", "Choisis une date et une heure.");
    setSimulated(ms);
    setClockState(ms);
  };
  const resetClock = () => {
    setSimulated(null);
    setClockState(null);
    setClockInput(msToParisLocal(Date.now()));
  };

  const journalText = anomalies.map((a) => `${new Date(a.at).toLocaleString("fr-FR", { timeZone: serviceConfig().tz })} · ${a.prenom ?? "—"} · ${a.kind}${a.is_test ? " (test)" : ""} · ${a.detail ?? ""}`).join("\n");
  const done = Object.values(results).filter((r): r is TestResult => r !== "running");
  const counts = { ok: done.filter((r) => r.status === "ok").length, ko: done.filter((r) => r.status === "ko").length, skip: done.filter((r) => r.status === "skip").length };

  return (
    <div className="max-w-[1040px]">
      <PageHeader title="Mode test" subtitle="Réservé au responsable. Les tests n'envoient rien à tes collègues : seulement à tes appareils ou au compte de test." />

      {clock !== null && (
        <div className="mb-4">
          <Alert tone="warn">Horloge simulée : {msToParisLocal(clock).replace("T", " ")} (Paris). Les tests l&apos;utilisent ; l&apos;app garde l&apos;heure réelle.</Alert>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card as="section" aria-label="Diagnostic en direct">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-heading font-semibold text-fg">Diagnostic en direct</h2>
              <Button icon={RefreshCw} onClick={() => void refresh()}>Actualiser</Button>
            </div>
            {diag === null ? (
              <p className="text-small text-muted">Chargement…</p>
            ) : (
              <ul className="space-y-2.5">
                {diag.map((d) => (
                  <li key={d.id} className="flex items-start gap-3">
                    <span aria-label={d.level === "ok" ? "vert" : d.level === "warn" ? "orange" : "rouge"} className={`mt-1.5 size-2.5 shrink-0 rounded-full ${DOT[d.level]}`} />
                    <span className="min-w-0 text-small">
                      <span className="font-medium text-fg">{d.label}</span>
                      <span className="block text-muted">{d.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card as="section" aria-label="Lancer tous les tests">
            <h2 className={h2}>Lancer tous les tests</h2>
            <Button variant="primary" full icon={Play} disabled={running || busy} onClick={runEverything}>{running ? "Tests en cours…" : "Lancer tous les tests"}</Button>
            {done.length > 0 && (
              <p className="mt-3 text-body font-medium" aria-live="polite">
                <span className="text-ok">{counts.ok} OK</span> · <span className="text-danger">{counts.ko} KO</span> · <span className="text-muted">{counts.skip} non testés</span>
              </p>
            )}
            {report && (
              <div className="mt-3">
                <Button full icon={ClipboardCopy} onClick={() => void copy(report, "Le rapport")}>Copier le rapport</Button>
                <textarea readOnly value={report} rows={8} aria-label="Rapport de test" className={`${inputClass} mt-2 !h-auto py-2 font-mono text-caption`} />
              </div>
            )}
          </Card>

          <Card as="section" aria-label="Réglages des tests">
            <h2 className={h2}>Réglages des tests</h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="accel" className="text-body text-fg">Délai de relance accéléré (s)</label>
                <IntInput id="accel" value={settings.accel} max={600} onChange={(n) => setSettings((s) => ({ ...s, accel: Math.max(1, n) }))} className={pill} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="step" className="text-body text-fg">Pas du planificateur simulé (s)</label>
                <IntInput id="step" value={settings.step} max={120} onChange={(n) => setSettings((s) => ({ ...s, step: Math.max(5, n) }))} className={pill} />
              </div>
              <label className="flex min-h-11 items-center gap-3 text-body text-fg">
                <input type="checkbox" checked={settings.push} onChange={(e) => setSettings((s) => ({ ...s, push: e.target.checked }))} className="size-5 accent-[var(--color-accent)]" />
                Envoyer aussi les notifications des tests sur mon appareil
              </label>
            </div>

            <h3 className="mb-1 mt-5 text-body font-medium text-fg">Simulateur d&apos;horloge</h3>
            <p className="mb-2 text-small text-muted">Faire comme s&apos;il était… (tests uniquement)</p>
            <input type="datetime-local" value={clockInput} onChange={(e) => setClockInput(e.target.value)} aria-label="Date et heure simulées (Paris)" className={inputClass} />
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Button variant="primary" onClick={applyClock}>Appliquer</Button>
              <Button onClick={resetClock}>Heure réelle</Button>
            </div>
          </Card>

          <Card as="section" aria-label="Compte de test">
            <h2 className={h2}>Compte de test</h2>
            {status?.test_user ? (
              <>
                <p className="text-body text-fg">
                  Désigné : <span className="font-medium">{status.test_user.prenom}</span> · {status.subs.test > 0 ? `${status.subs.test} appareil abonné` : "aucun appareil abonné aux notifications"}
                </p>
                <Button full disabled={busy} onClick={() => void designate(true)} className="mt-3">Retirer le compte de test</Button>
              </>
            ) : (
              <p className="text-small text-muted">Aucun. Crée un 2ᵉ compte caissier (ou prends le tien sur un autre téléphone), puis désigne-le par son email : c&apos;est le seul compte qui recevra les tâches et notifications de test.</p>
            )}
            {!status?.test_user && (
              <div className="mt-3 flex gap-2">
                <Input type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email du compte de test" aria-label="Email du compte de test" className="min-w-0 flex-1" />
                <Button variant="primary" disabled={busy || !email.includes("@")} onClick={() => void designate()}>Désigner</Button>
              </div>
            )}
          </Card>

          <Card as="section" aria-label="Missions">
            <h2 className={h2}>Missions</h2>
            <p className="mb-3 text-small text-muted">Une mission n&apos;est qu&apos;un rappel : ni case, ni relance de 5 min, ni bilan. Les envois partent vers tes appareils (ou le compte de test), jamais vers tes collègues. Rien n&apos;est créé.</p>
            <div className="space-y-3">
              <Button variant="primary" full icon={Send} disabled={simulating} onClick={() => void sendMissionTest("self")}>Envoyer un rappel de mission de test</Button>
              {status?.test_user && (
                <Button full disabled={simulating} onClick={() => void sendMissionTest("test")}>Envoyer au compte de test ({status.test_user.prenom})</Button>
              )}
              {simulating ? (
                <Button full icon={Square} onClick={() => { stopSim.current = true; }}>Arrêter la simulation</Button>
              ) : (
                <Button full icon={FastForward} onClick={() => void simulateMission()}>Simuler « toutes les 30 min » (accéléré)</Button>
              )}
              <p className="text-caption text-subtle">Simulation : « Tour de table » de 12h à 18h, un rappel toutes les {Math.max(3, settings.step)} s au lieu de 30 min (13 rappels). Règle le rythme avec « Pas du planificateur simulé ».</p>
              <Button full icon={CheckCheck} disabled={simulating} onClick={() => void checkMissions()}>Vérifier : aucune case, relance ni bilan</Button>
            </div>
            {mSay && <div className="mt-3"><Alert>{mSay}</Alert></div>}
            {isolation && <div className="mt-3"><Alert tone={isolation.ok ? "ok" : "danger"}>{isolation.text}</Alert></div>}
          </Card>
        </div>

        <div className="space-y-4">
          <section aria-label="Les tests">
            <h2 className={h2}>Les 14 tests</h2>
            <ul className="space-y-3">
              {TESTS.map((t) => {
                const r = results[t.id];
                const res = r && r !== "running" ? r : null;
                return (
                  <li key={t.id}>
                    <Card>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-body font-medium text-fg"><span className="tnum text-accent-ink">{t.n}.</span> {t.title}</p>
                          <p className="text-small text-muted">{t.hint}{t.needsTestUser ? " · compte de test requis" : ""}{t.manual ? " · manuel" : ""}</p>
                        </div>
                        <span data-result={res?.status ?? (r === "running" ? "running" : "idle")} className="shrink-0">
                          <Badge tone={res?.status === "ok" ? "ok" : res?.status === "ko" ? "danger" : r === "running" ? "accent" : "neutral"}>
                            {res?.status === "ok" ? "OK" : res?.status === "ko" ? "KO" : res?.status === "skip" ? "Non testé" : r === "running" ? "En cours…" : "—"}
                          </Badge>
                        </span>
                      </div>
                      {r === "running" && says[t.id] && <div className="mt-2"><Alert>{says[t.id]}</Alert></div>}
                      {res && (
                        <>
                          <p className="mt-2 text-small text-fg">{res.detail} <span className="text-subtle">({res.ms} ms)</span></p>
                          {res.checks && res.checks.length > 0 && (
                            <details className="mt-2">
                              <summary className="min-h-11 cursor-pointer content-center text-small font-medium text-accent-ink">Voir les {res.checks.length} vérifications</summary>
                              <ul className="mt-1 space-y-1.5">
                                {res.checks.map((c, i) => (
                                  <li key={i} className={`rounded-control px-3 py-2 text-small ${c.ok ? "bg-surface-2" : "bg-danger/10"}`}>
                                    <span className="inline-flex items-center gap-1.5 font-medium text-fg">{c.ok ? <Check aria-label="Réussi" size={14} strokeWidth={2} className="text-ok" /> : <X aria-label="Échec" size={14} strokeWidth={2} className="text-danger" />}{c.label}</span>
                                    {!c.ok && <span className="block text-muted">attendu : {c.expected} · obtenu : {c.got}</span>}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </>
                      )}
                      <Button full disabled={running || r === "running"} onClick={() => void runTest(t.id)} className="mt-3">{r === "running" ? "En cours…" : t.manual ? "Envoyer la notification" : "Lancer ce test"}</Button>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>

          <Card as="section" aria-label="Journal d'anomalies">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-heading font-semibold text-fg">Journal d&apos;anomalies ({anomalies.length})</h2>
              <Button icon={Search} onClick={() => void scan()}>Chercher</Button>
            </div>
            {anomalies.length === 0 ? (
              <p className="text-small text-muted">Aucune anomalie récente.</p>
            ) : (
              <ul className="max-h-80 space-y-2 overflow-y-auto">
                {anomalies.map((a) => (
                  <li key={a.id} className="rounded-control bg-surface-2 px-3 py-2 text-small">
                    <span className="tnum font-medium text-accent-ink">{new Date(a.at).toLocaleString("fr-FR", { timeZone: serviceConfig().tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>{" "}
                    <span className="font-medium text-fg">{a.prenom ?? "—"}</span> · {a.kind}{a.is_test ? " (test)" : ""}
                    {a.detail && <span className="block text-muted">{a.detail}</span>}
                  </li>
                ))}
              </ul>
            )}
            <Button full icon={Bug} onClick={() => void copyLastError()} className="mt-3">Copier la dernière erreur technique</Button>
            <p className="mt-1 text-caption text-subtle">Si « Pas enregistré » apparaît, touche ce bouton puis colle le texte dans la conversation.</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Button icon={ClipboardCopy} disabled={anomalies.length === 0} onClick={() => void copy(journalText, "Le journal")}>Copier</Button>
              <Button variant="danger" icon={Trash2} disabled={anomalies.length === 0} onClick={() => void clearJournal()}>Effacer</Button>
            </div>
          </Card>

          <Card as="section" aria-label="Tâches de test">
            <h2 className={h2}>Tâches de test ({testTasks.length})</h2>
            <p className="mb-2 text-small text-muted">Créées par les tests, séparées des vraies : elles n&apos;apparaissent nulle part ailleurs dans l&apos;app.</p>
            {testTasks.length === 0 ? (
              <p className="text-small text-muted">Aucune pour l&apos;instant.</p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {testTasks.map((t) => (
                  <li key={t.id}>
                    <Link href={`/taches/${t.id}?j=${dateKey(serviceDate(testNow()))}`} className="flex min-h-11 items-center gap-3 rounded-control bg-surface-2 px-3 py-2 text-small text-fg hover:bg-hairline">
                      <span className="tnum font-medium text-accent-ink">{timeLabel(t)}</span>
                      <span className="min-w-0 flex-1 break-words">{t.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card as="section" aria-label="Nettoyage">
            <h2 className={h2}>Données de test</h2>
            <p className="mb-3 text-small text-muted">{status ? `${status.test_tasks} tâche${status.test_tasks > 1 ? "s" : ""} de test en base.` : ""} Elles sont marquées is_test et invisibles des autres utilisateurs.</p>
            <Button variant="danger" full icon={Eraser} disabled={busy || running} onClick={() => void cleanup()}>Nettoyer les données de test</Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
