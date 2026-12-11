"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Building2, CalendarDays, CalendarRange, ClipboardList, FlaskConical, History, ListChecks, LogOut, Monitor, Moon, Settings2, Sun } from "lucide-react";
import { MyRestoCard } from "@/components/MyRestoCard";
import { NotifSettings } from "@/components/NotifSettings";
import { PaySettingsCard } from "@/components/PaySettingsCard";
import { NotificationCard } from "@/components/NotificationCard";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { Lab } from "@/components/stock/bits";
import { Switch } from "@/components/Switch";
import { TestNotification } from "@/components/TestNotification";
import { Badge, Button, ButtonLink, Card, CardHeader, Chip, Input, PageHeader, Select } from "@/components/ui";
import { isPlatformAdmin } from "@/lib/admin-data";
import { signOut } from "@/lib/auth";
import { buildNotification } from "@/lib/notify";
import { formatMinutes, handoverChoices, reminderLabel, serviceEndExt } from "@/lib/service";
import { SPLASH_SETTING_KEY } from "@/lib/splash";
import { updateState, useAppState } from "@/lib/store";
import type { ThemePref } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";
import { REMINDERS, type Reminder } from "@/lib/types";
import { cleanPrenom, isPrenom } from "@/lib/validate";

const BILAN_LEADS = [0, 5, 10, 15, 30, 45] as const;
const THEMES: { pref: ThemePref; label: string; icon: typeof Sun }[] = [
  { pref: "dark", label: "Sombre", icon: Moon },
  { pref: "light", label: "Clair", icon: Sun },
  { pref: "system", label: "Appareil", icon: Monitor },
];

/** Une ligne « libellé + interrupteur ». */
const SwitchRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-body text-fg">{label}</span>
    {children}
  </div>
);

export default function SettingsPage() {
  const state = useAppState();
  const [prenom, setPrenom] = useState<string | null>(null);
  const [busyOut, setBusyOut] = useState(false);
  const [askOut, setAskOut] = useState(false);
  const theme = useTheme();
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

  const compte = (
    <Card as="section" aria-label="Mon compte">
      <CardHeader title="Mon compte" action={<Badge tone={manager ? "accent" : "neutral"}>{manager ? "Responsable" : "Caissier"}</Badge>} />
      <Lab htmlFor="prenom">Prénom</Lab>
      <div className="flex gap-2">
        <Input id="prenom" value={draft} maxLength={30} onChange={(e) => setPrenom(e.target.value)} />
        <Button
          variant="primary"
          disabled={!canSave}
          onClick={() => {
            void updateState((s) => ({ ...s, profile: { ...s.profile, prenom: cleaned } }));
            setPrenom(null);
          }}
        >
          OK
        </Button>
      </div>
      <p className="mt-3 break-all text-small text-muted">{profile.email}</p>
    </Card>
  );

  const service = manager ? (
    <Card as="section" aria-label="Gérer le service">
      <CardHeader title="Gérer le service" subtitle="Toi seul(e) crées les tâches. Elles arrivent aux caissiers selon leur planning." />
      <div className="grid gap-2 sm:grid-cols-2">
        <ButtonLink href="/taches" variant="primary" icon={ListChecks}>Tâches et missions</ButtonLink>
        <ButtonLink href="/equipe" icon={CalendarDays}>Planning équipe</ButtonLink>
        <ButtonLink href="/planning" icon={CalendarRange}>Mon planning (je travaille aussi)</ButtonLink>
        <ButtonLink href="/suivi" icon={ClipboardList}>Suivi du service</ButtonLink>
        <ButtonLink href="/test" icon={FlaskConical}>Mode test</ButtonLink>
        <ButtonLink href="/admin" icon={Settings2}>Administration du resto</ButtonLink>
      </div>
    </Card>
  ) : (
    <Card as="section" aria-label="Mon planning">
      <CardHeader title="Mon planning" subtitle="Tes tâches arrivent d'après ton planning : Jour, Soir ou Repos." />
      <ButtonLink href="/planning" variant="primary" icon={CalendarDays} full>Mon planning (Jour / Soir / Repos)</ButtonLink>
      <p className="mt-3 text-small text-subtle">Relève entre les équipes : {formatMinutes(settings.handover)} (choisie par le responsable).</p>
    </Card>
  );

  const releve = manager && (
    <Card as="section" aria-label="Relève entre les équipes">
      <CardHeader title="Relève entre les équipes" subtitle="Fin de l'équipe Jour, début de l'équipe Soir (la même pour tous)" />
      <label htmlFor="releve" className="sr-only">Heure de la relève</label>
      <Select
        id="releve"
        value={settings.handover}
        onChange={(e) => {
          const h = Number(e.target.value);
          void updateState((s) => ({ ...s, settings: { ...s.settings, handover: h } }));
        }}
      >
        {handoverChoices().map((h) => (
          <option key={h} value={h}>{formatMinutes(h)}</option>
        ))}
      </Select>
    </Card>
  );

  const prevenir = manager && (
    <Card as="section" aria-label="Me prévenir">
      <CardHeader title="Me prévenir" subtitle="Un caissier refuse une tâche · il change son planning pour aujourd'hui ou demain · résumé des tâches non faites à la fin de chaque équipe." />
      <SwitchRow label="Notifications du responsable">
        <Switch checked={settings.managerNotify} label="Notifications du responsable" onChange={(v) => void updateState((s) => ({ ...s, settings: { ...s.settings, managerNotify: v } }))} />
      </SwitchRow>
    </Card>
  );

  const apparence = (
    <Card as="section" aria-label="Apparence">
      <CardHeader title="Apparence" subtitle="Réglage propre à cet appareil." />
      <div role="radiogroup" aria-label="Thème" className="grid grid-cols-3 gap-2">
        {THEMES.map((t) => (
          <Chip key={t.pref} role="radio" on={theme.pref === t.pref} onClick={() => theme.setPref(t.pref)}>
            <t.icon size={16} strokeWidth={1.5} aria-hidden /> {t.label}
          </Chip>
        ))}
      </div>
    </Card>
  );

  const rappels = (
    <Card as="section" aria-label="Mes rappels">
      <CardHeader title="Mes rappels" />
      {manager && (
        <>
          <p className="mb-2 text-small font-medium text-muted">Rappel par défaut des nouvelles tâches</p>
          <div className="grid grid-cols-3 gap-2">
            {REMINDERS.map((r: Reminder) => (
              <Chip key={r} on={settings.defaultRemind === r} onClick={() => void updateState((s) => ({ ...s, settings: { ...s.settings, defaultRemind: r } }))}>
                {reminderLabel(r)}
              </Chip>
            ))}
          </div>
        </>
      )}
      <div className={manager ? "mt-4" : ""}>
        <SwitchRow label="Recevoir les rappels">
          <Switch checked={settings.notify} label="Recevoir les rappels" onChange={(v) => void updateState((s) => ({ ...s, settings: { ...s.settings, notify: v } }))} />
        </SwitchRow>
      </div>
    </Card>
  );

  const bilan = (
    <Card as="section" aria-label="Bilan de fin de service">
      <CardHeader title="Bilan de fin de service" subtitle="Envoyer le bilan avant la fin de mon équipe" />
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Envoyer le bilan avant la fin">
        {BILAN_LEADS.map((m) => (
          <Chip key={m} on={settings.bilanLead === m} onClick={() => void updateState((s) => ({ ...s, settings: { ...s.settings, bilanLead: m } }))}>
            {m === 0 ? "À la fin" : `${m} min avant`}
          </Chip>
        ))}
      </div>
      <p className="mt-3 text-small text-subtle">
        Fin de l&apos;équipe Jour = ta relève ({formatMinutes(settings.handover)}), fin de l&apos;équipe Soir = {formatMinutes(serviceEndExt() % 1440)}. Pas de notification s&apos;il ne reste rien. Il faut avoir indiqué ton équipe dans « Mon planning ».
      </p>
      <ButtonLink href="/historique" variant="secondary" icon={History} className="mt-3">Voir l&apos;historique</ButtonLink>
    </Card>
  );

  const notifs = (
    <Card as="section" aria-label="Notifications">
      <CardHeader title="Notifications" />
      <NotifSettings />
    </Card>
  );

  const apercu = (
    <Card as="section" aria-label="Aperçu">
      <CardHeader title="Aperçu" />
      {sample && <div className="mb-4 rounded-control bg-surface-2 p-3"><NotificationCard {...buildNotification(sample, "test")} /></div>}
      <TestNotification task={sample} />
    </Card>
  );

  const ouverture = (
    <Card as="section" aria-label="Ouverture de l'app">
      <CardHeader title="Ouverture de l'app" />
      <SwitchRow label="Afficher l'écran de présentation">
        <Switch checked={splashOn} label="Afficher l'écran de présentation" onChange={changeSplash} />
      </SwitchRow>
      <p className="mt-2 text-small text-subtle">Une courte animation au lancement de l&apos;app (réglage propre à ce téléphone).</p>
    </Card>
  );

  const plateforme = platform && (
    <Card as="section" aria-label="Plateforme">
      <CardHeader title="Plateforme" subtitle="Créer un resto, donner un code à son responsable, régler un resto." />
      <ButtonLink href="/admin/restos" icon={Building2} full>Tous les restos</ButtonLink>
    </Card>
  );

  return (
    <>
      <PageHeader title="Réglages" subtitle={`${profile.prenom} · ${profile.email}`} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {compte}
          {service}
          {releve}
          {prevenir}
          <PaySettingsCard uid={profile.id} />
        </div>
        <div className="min-w-0 space-y-4">
          {apparence}
          {rappels}
          {bilan}
          {notifs}
          {apercu}
          {ouverture}
          <MyRestoCard />
          {plateforme}
        </div>
      </div>

      <div className="mt-6 max-w-md">
        <Button variant="danger" icon={LogOut} full disabled={busyOut} onClick={() => setAskOut(true)}>
          {busyOut ? "Déconnexion…" : "Me déconnecter"}
        </Button>
        <p className="mt-2 text-small text-subtle">Tu restes connecté tant que tu ne te déconnectes pas ici.</p>
      </div>
      {askOut && (
        <Confirm
          danger
          title="Te déconnecter ?"
          text="Tu devras te reconnecter avec ton email et ton mot de passe."
          yes="Me déconnecter"
          onYes={async () => {
            setBusyOut(true);
            await signOut();
          }}
          onClose={() => setAskOut(false)}
        />
      )}
    </>
  );
}
