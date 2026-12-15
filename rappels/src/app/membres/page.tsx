"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Share2, Smartphone } from "lucide-react";
import { serviceConfig } from "@/lib/service";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { Confirm } from "@/components/stock/Confirm";
import { Switch } from "@/components/Switch";
import { Alert, Badge, Button, Card, CardHeader, Chip, PageHeader, SectionTitle } from "@/components/ui";
import { setCoursesAcces, useCoursesInfo } from "@/lib/courses-data";
import { useAppState, useNowMs } from "@/lib/store";
import {
  createInvitation,
  currentResto,
  inviteLink,
  installLink,
  listInvitations,
  listMembers,
  prettyCode,
  revokeInvitation,
  setMemberActive,
  setMemberRole,
  setOpenSignup,
  type Invitation,
  type Member,
} from "@/lib/team-admin";
import { showToast } from "@/lib/toast";

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: serviceConfig().tz });
const roleName = (r: string) => (r === "responsable" ? "Responsable" : "Caissier");

/** Équipe et accès (responsable) : inviter avec un code ou un lien, changer les rôles, retirer / réintégrer un membre. */
function TeamAccess() {
  const app = useAppState();
  const nowMs = useNowMs();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [resto, setResto] = useState<{ nom: string; slug: string | null; inscriptionLibre: boolean } | null>(null);
  const [role, setRole] = useState<"caissier" | "responsable">("caissier");
  const [days, setDays] = useState(7);
  const [uses, setUses] = useState(1);
  const [fresh, setFresh] = useState<{ code: string; role: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [askRemove, setAskRemove] = useState<Member | null>(null);
  const restoId = app?.profile.restoId ?? null;
  const courses = useCoursesInfo(restoId);

  const reload = useCallback(() => {
    void listMembers().then(setMembers, () => setError("Impossible de charger l'équipe. Vérifie ta connexion."));
    void listInvitations().then(setInvites, () => undefined);
    if (restoId) void currentResto(restoId).then(setResto, () => undefined);
  }, [restoId]);
  useEffect(() => {
    reload();
  }, [reload]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      showToast(ok, "");
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  async function create() {
    setBusy(true);
    setError("");
    try {
      const r = await createInvitation(role, days, uses);
      setFresh({ code: r.code, role });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  async function share(code: string) {
    const url = inviteLink(code, undefined, resto?.slug);
    const text = `Rejoins ${resto?.nom ?? "l'équipe"} sur l'app : ${url} (code ${prettyCode(code)})`;
    try {
      if (navigator.share) await navigator.share({ title: "Invitation", text, url });
      else {
        await navigator.clipboard.writeText(text);
        showToast("Lien copié", "Envoie-le à la personne.");
      }
    } catch {
      /* partage annulé */
    }
  }

  async function shareInstall() {
    if (!resto?.slug) return;
    const url = installLink(resto.slug);
    const text = `Installe l'app ${resto.nom} sur ton téléphone : ${url}`;
    try {
      if (navigator.share) await navigator.share({ title: resto.nom, text, url });
      else {
        await navigator.clipboard.writeText(text);
        showToast("Lien copié", "Envoie-le à la personne.");
      }
    } catch {
      /* partage annulé */
    }
  }

  if (!app || members === null) return error ? <Alert tone="danger">{error}</Alert> : <Skeleton />;
  const active = invites.filter((i) => !i.revoked && i.uses < i.maxUses && Date.parse(i.expiresAt) > (nowMs ?? 0));
  const validity = (d: number) => (d === 1 ? "24 h" : `${d} jours`);

  return (
    <>
      <PageHeader title="Équipe et accès" subtitle={resto?.nom} />
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Card as="section" aria-label="Inviter">
            <CardHeader title="Inviter quelqu'un" />
            <p className="mb-2 text-small font-medium text-muted">Rôle</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {(["caissier", "responsable"] as const).map((r) => (
                <Chip key={r} on={role === r} onClick={() => setRole(r)}>{roleName(r)}</Chip>
              ))}
            </div>
            <p className="mb-2 text-small font-medium text-muted">Valable</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {[1, 7, 30].map((d) => (
                <Chip key={d} on={days === d} onClick={() => setDays(d)}>{validity(d)}</Chip>
              ))}
            </div>
            <p className="mb-2 text-small font-medium text-muted">Pour</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {[1, 5, 20].map((u) => (
                <Chip key={u} on={uses === u} onClick={() => setUses(u)}>{u === 1 ? "1 personne" : `${u} personnes`}</Chip>
              ))}
            </div>
            <Button variant="primary" full icon={Plus} disabled={busy} onClick={() => void create()}>Créer un code</Button>

            {fresh && (
              <div className="mt-4 rounded-card border border-accent/40 bg-accent-soft p-4 text-center" role="status">
                <p className="text-small font-medium text-muted">Code {roleName(fresh.role).toLowerCase()} · {validity(days)}</p>
                <p className="tnum my-2 select-all text-display font-semibold tracking-[0.15em] text-fg">{prettyCode(fresh.code)}</p>
                <p className="mb-3 text-small text-muted">La personne crée son compte avec ce code (ou touche le lien) : elle arrive directement dans ton resto.</p>
                <Button variant="primary" full icon={Share2} onClick={() => void share(fresh.code)}>Partager le lien</Button>
              </div>
            )}

            {active.length > 0 && (
              <>
                <h3 className="mb-2 mt-5 text-body font-medium text-fg">Codes en cours ({active.length})</h3>
                <ul className="divide-y divide-hairline rounded-control border border-hairline">
                  {active.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span>
                        <span className="tnum block text-body font-medium tracking-wider text-fg">{prettyCode(i.code)}</span>
                        <span className="block text-small text-muted">{roleName(i.role)} · {i.uses}/{i.maxUses} · jusqu&apos;au {day(i.expiresAt)}</span>
                      </span>
                      <span className="flex gap-2">
                        <Button variant="secondary" icon={Share2} aria-label={`Partager le code ${prettyCode(i.code)}`} onClick={() => void share(i.code)}>Partager</Button>
                        <Button variant="danger" disabled={busy} onClick={() => void act(() => revokeInvitation(i.id), "Code annulé")}>Annuler</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          {resto?.slug && (
            <Card as="section" aria-label="Installer l'app">
              <CardHeader title="Installer l'app" subtitle={`Ce lien installe l'app avec le nom et l'icône de ${resto.nom}.`} />
              <Button variant="secondary" full icon={Smartphone} onClick={() => void shareInstall()}>Partager le lien d&apos;installation</Button>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <Card as="section" aria-label="Membres" pad={false}>
            <div className="px-4 pt-4 md:px-5 md:pt-5"><SectionTitle>Membres ({members.filter((m) => m.actif).length})</SectionTitle></div>
            <ul className="divide-y divide-hairline border-t border-hairline">
              {members.map((m) => (
                <li key={m.userId} className={`px-4 py-3 md:px-5 ${m.actif ? "" : "opacity-60"}`}>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-body font-medium text-fg">{m.prenom}{m.moi ? " (toi)" : ""}</span>
                    <Badge tone={m.role === "responsable" ? "accent" : "neutral"}>{roleName(m.role)}</Badge>
                    {!m.actif && <Badge tone="warn">Retiré</Badge>}
                  </p>
                  <p className="break-all text-small text-muted">{m.email}</p>
                  {courses?.actif && m.actif && m.role === "caissier" && (
                    <div className="mt-2 flex min-h-control items-center justify-between gap-3">
                      <span className="text-small text-fg">Accès à Courses</span>
                      <Switch
                        checked={m.coursesAcces}
                        label={`Accès à Courses pour ${m.prenom}`}
                        onChange={(on) => void act(() => setCoursesAcces(m.userId, on), on ? `Courses ouvert à ${m.prenom}` : `Courses retiré à ${m.prenom}`)}
                      />
                    </div>
                  )}
                  {!m.moi && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.actif && (
                        <Button variant="secondary" disabled={busy} onClick={() => void act(() => setMemberRole(m.userId, m.role === "responsable" ? "caissier" : "responsable"), "Rôle changé")}>
                          {m.role === "responsable" ? "Passer caissier" : "Passer responsable"}
                        </Button>
                      )}
                      <Button
                        variant={m.actif ? "danger" : "secondary"}
                        disabled={busy}
                        onClick={() => (m.actif ? setAskRemove(m) : void act(() => setMemberActive(m.userId, true), "Réintégré"))}
                      >
                        {m.actif ? "Retirer" : "Réintégrer"}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          {resto && (
            <Card as="section" aria-label="Inscription">
              <CardHeader title="Inscription sans code" />
              <div className="flex items-center justify-between gap-3">
                <p className="text-body text-fg">N&apos;importe qui peut créer un compte et rejoindre {resto.nom} sans code</p>
                <Switch checked={resto.inscriptionLibre} label="Inscription sans code" onChange={(on) => void act(() => setOpenSignup(on), on ? "Inscription sans code activée" : "Code obligatoire")} />
              </div>
              <p className="mt-2 text-small text-subtle">Conseillé : désactive-la et donne un code à chaque nouvel employé.</p>
            </Card>
          )}
        </div>
      </div>

      {askRemove && (
        <Confirm
          danger
          title={`Retirer ${askRemove.prenom} ?`}
          text="Son historique reste ; tu peux le réintégrer."
          yes="Retirer"
          onYes={() => void act(() => setMemberActive(askRemove.userId, false), "Retiré de l'équipe")}
          onClose={() => setAskRemove(null)}
        />
      )}
    </>
  );
}

export default function MembersPage() {
  return (
    <ManagerOnly>
      <TeamAccess />
    </ManagerOnly>
  );
}
