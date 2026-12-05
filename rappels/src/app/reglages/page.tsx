"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { MyRestoCard } from "@/components/MyRestoCard";
import { NotifSettings } from "@/components/NotifSettings";
import { PaySettingsCard } from "@/components/PaySettingsCard";
import { NotificationCard } from "@/components/NotificationCard";
import { Skeleton } from "@/components/Skeleton";
import { Switch } from "@/components/Switch";
import { TestNotification } from "@/components/TestNotification";
import { isPlatformAdmin } from "@/lib/admin-data";
import { signOut } from "@/lib/auth";
import { buildNotification } from "@/lib/notify";
import { formatMinutes, handoverChoices, reminderLabel, serviceEndExt } from "@/lib/service";
import { SPLASH_SETTING_KEY } from "@/lib/splash";
import { updateState, useAppState } from "@/lib/store";
import { REMINDERS, type Reminder } from "@/lib/types";
import { cleanPrenom, isPrenom } from "@/lib/validate";

const card = "rounded-3xl bg-white p-4 shadow-card";
const h2 = "h-street mb-3 text-xl";
const BILAN_LEADS = [0, 5, 10, 15, 30, 45] as const;
const field = "min-h-12 w-full rounded-2xl border-2 border-line bg-white px-4 text-[17px] font-semibold focus:border-pink";

export default function SettingsPage() {
  const state = useAppState();
  const [prenom, setPrenom] = useState<string | null>(null);
  const [busyOut, setBusyOut] = useState(false);
  const [platform, setPlatform] = useState(false);
  useEffect(() => {
    void isPlatformAdmin().then(setPlatform);
  }, []);
  // Réglage propre à l'appareil (lu par un petit script au démarrage, avant tout affichage) : activé par défaut.
  const [splashOn, setSplashOn] = useState(() => {
    try {
      return localStorage.getItem(SPLASH_SETTING_KEY) !== "off";
    } catch {
      return true;
    }
  });
  const changeSplash = (on: boolean) => {
    setSplashOn(on);
    try {
      if (on) localStorage.removeItem(SPLASH_SETTING_KEY);
      else localStorage.setItem(SPLASH_SETTING_KEY, "off");
    } catch {
      /* stockage indisponible : le réglage vaut pour cette ouverture seulement */
    }
  };
  if (!state) return <Skeleton />;

  const { profile, settings } = state;
  const draft = prenom ?? profile.prenom;
  const cleaned = cleanPrenom(draft);
  const canSave = isPrenom(cleaned) && cleaned !== profile.prenom;
  const sample = state.tasks[0];
  const manager = profile.role === "responsable";

  return (
    <>
      <Header title="Réglages" />
      <div className="space-y-4">
        <section className={card}>
          <h2 className={h2}>Mon compte</h2>
          <label htmlFor="prenom" className="mb-2 block text-sm font-semibold text-mute">Prénom</label>
          <div className="flex gap-2">
            <input id="prenom" value={draft} maxLength={30} onChange={(e) => setPrenom(e.target.value)} className={field} />
            <button
              type="button"
              disabled={!canSave}
              onClick={() => {
                void updateState((s) => ({ ...s, profile: { ...s.profile, prenom: cleaned } }));
                setPrenom(null);
              }}
              className="min-h-12 shrink-0 rounded-full bg-pink px-5 text-base font-extrabold text-white disabled:opacity-40"
            >
              OK
            </button>
          </div>
          <p className="mt-3 text-sm text-mute">{profile.email}</p>
          <span className="mt-2 inline-block rounded-full bg-pink-soft px-3 py-1 text-xs font-extrabold uppercase text-pink-deep">
            {profile.role === "responsable" ? "Responsable" : "Caissier"}
          </span>
        </section>

        {manager ? (
          <>
            <section className={card}>
              <h2 className={h2}>Gérer le service</h2>
              <p className="mb-3 text-sm text-mute">Toi seul(e) crées les tâches. Elles arrivent aux caissiers selon leur planning.</p>
              <Link href="/taches" className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pink text-base font-extrabold text-white shadow-pop">Tâches et missions</Link>
              <Link href="/equipe" className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">📅 Planning équipe</Link>
              <Link href="/planning" className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">🗓️ Mon planning (je travaille aussi)</Link>
              <Link href="/suivi" className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">📋 Suivi du service</Link>
              <Link href="/test" className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">🧪 Mode test</Link>
              <Link href="/admin" className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">⚙️ Administration du resto</Link>
            </section>

            <section className={card}>
              <h2 className={h2}>Relève entre les équipes</h2>
              <p className="mb-2 text-sm font-semibold text-mute">Fin de l&apos;équipe Jour, début de l&apos;équipe Soir (la même pour tous)</p>
              <label htmlFor="releve" className="sr-only">Heure de la relève</label>
              <select
                id="releve"
                value={settings.handover}
                onChange={(e) => {
                  const h = Number(e.target.value);
                  void updateState((s) => ({ ...s, settings: { ...s.settings, handover: h } }));
                }}
                className={field}
              >
                {handoverChoices().map((h) => (
                  <option key={h} value={h}>
                    {formatMinutes(h)}
                  </option>
                ))}
              </select>
            </section>

            <section className={card}>
              <h2 className={h2}>Me prévenir</h2>
              <p className="mb-3 text-sm text-mute">Un caissier refuse une tâche · il change son planning pour aujourd&apos;hui ou demain · résumé des tâches non faites à la fin de chaque équipe.</p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-semibold">Notifications du responsable</span>
                <Switch checked={settings.managerNotify} label="Notifications du responsable" onChange={(v) => void updateState((s) => ({ ...s, settings: { ...s.settings, managerNotify: v } }))} />
              </div>
            </section>
          </>
        ) : (
          <section className={card}>
            <h2 className={h2}>Mon planning</h2>
            <p className="mb-3 text-sm text-mute">Tes tâches arrivent d&apos;après ton planning : Jour, Soir ou Repos.</p>
            <Link href="/planning" className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pink text-base font-extrabold text-white shadow-pop">
              Mon planning (Jour / Soir / Repos)
            </Link>
            <p className="mt-3 text-xs text-mute">Relève entre les équipes : {formatMinutes(settings.handover)} (choisie par le responsable).</p>
          </section>
        )}

        <PaySettingsCard uid={profile.id} />

        <section className={card}>
          <h2 className={h2}>Mes rappels</h2>
          {manager && (
            <>
              <p className="mb-2 text-sm font-semibold text-mute">Rappel par défaut des nouvelles tâches</p>
              <div className="grid grid-cols-3 gap-2">
                {REMINDERS.map((r: Reminder) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={settings.defaultRemind === r}
                    onClick={() => void updateState((s) => ({ ...s, settings: { ...s.settings, defaultRemind: r } }))}
                    className={`min-h-12 rounded-2xl border-2 px-1 text-sm font-bold leading-tight ${settings.defaultRemind === r ? "border-pink bg-pink text-white" : "border-line bg-white"}`}
                  >
                    {reminderLabel(r)}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className={`${manager ? "mt-4 " : ""}flex items-center justify-between gap-3`}>
            <span className="text-[15px] font-semibold">Recevoir les rappels</span>
            <Switch checked={settings.notify} label="Recevoir les rappels" onChange={(v) => void updateState((s) => ({ ...s, settings: { ...s.settings, notify: v } }))} />
          </div>
        </section>

        <section className={card}>
          <h2 className={h2}>Bilan de fin de service</h2>
          <p className="mb-2 text-sm font-semibold text-mute">Envoyer le bilan avant la fin de mon équipe</p>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Envoyer le bilan avant la fin">
            {BILAN_LEADS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={settings.bilanLead === m}
                onClick={() => void updateState((s) => ({ ...s, settings: { ...s.settings, bilanLead: m } }))}
                className={`min-h-12 rounded-2xl border-2 px-1 text-sm font-bold leading-tight ${settings.bilanLead === m ? "border-pink bg-pink text-white" : "border-line bg-white"}`}
              >
                {m === 0 ? "À la fin" : `${m} min avant`}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-mute">
            Fin de l&apos;équipe Jour = ta relève ({formatMinutes(settings.handover)}), fin de l&apos;équipe Soir = {formatMinutes(serviceEndExt() % 1440)}. Pas de notification s&apos;il ne reste rien. Il faut avoir indiqué ton équipe dans « Mon planning ».
          </p>
          <Link href="/historique" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline underline-offset-4">Voir l&apos;historique</Link>
        </section>

        <section className={card}>
          <h2 className={h2}>Notifications</h2>
          <NotifSettings />
        </section>

        <section className={card}>
          <h2 className={h2}>Aperçu</h2>
          {sample && <div className="mb-4 rounded-2xl bg-pink-soft p-3"><NotificationCard {...buildNotification(sample, "test")} /></div>}
          <TestNotification task={sample} />
        </section>

        <section className={card}>
          <h2 className={h2}>Ouverture de l&apos;app</h2>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[15px] font-semibold">Afficher l&apos;écran de présentation</span>
            <Switch checked={splashOn} label="Afficher l'écran de présentation" onChange={changeSplash} />
          </div>
          <p className="mt-2 text-xs text-mute">Une courte animation au lancement de l&apos;app (réglage propre à ce téléphone).</p>
        </section>

        <MyRestoCard />

        {platform && (
          <section className={card}>
            <h2 className={h2}>Plateforme</h2>
            <p className="mb-3 text-sm text-mute">Créer un resto, donner un code à son responsable, régler un resto.</p>
            <Link href="/admin/restos" className="inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">🏢 Tous les restos</Link>
          </section>
        )}

        <button
          type="button"
          disabled={busyOut}
          onClick={async () => {
            if (!window.confirm("Te déconnecter ? Tu devras te reconnecter avec ton email et ton mot de passe.")) return;
            setBusyOut(true);
            await signOut();
          }}
          className="min-h-14 w-full rounded-full border-2 border-pink bg-white text-lg font-extrabold text-pink-deep disabled:opacity-60"
        >
          {busyOut ? "Déconnexion…" : "Me déconnecter"}
        </button>
        <p className="text-center text-xs text-mute">Tu restes connecté tant que tu ne te déconnectes pas ici.</p>
      </div>
    </>
  );
}
