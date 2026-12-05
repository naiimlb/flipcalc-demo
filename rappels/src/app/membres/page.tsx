"use client";

import { useCallback, useEffect, useState } from "react";
import { serviceConfig } from "@/lib/service";
import { Header } from "@/components/Header";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { Switch } from "@/components/Switch";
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

const card = "mb-5 rounded-3xl bg-white p-4 shadow-card";
const h2 = "mb-3 text-sm font-extrabold uppercase tracking-wide";
const chip = (on: boolean) => `min-h-11 rounded-full border-2 px-4 text-[15px] font-bold ${on ? "border-pink bg-pink text-white" : "border-line bg-white"}`;
const small = "min-h-11 rounded-full border-2 border-line bg-white px-3 text-sm font-bold disabled:opacity-50";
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
  const restoId = app?.profile.restoId ?? null;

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
        showToast("📋 Lien copié", "Envoie-le à la personne.");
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
        showToast("📋 Lien copié", "Envoie-le à la personne.");
      }
    } catch {
      /* partage annulé */
    }
  }

  if (!app || members === null) return error ? <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p> : <Skeleton />;
  const active = invites.filter((i) => !i.revoked && i.uses < i.maxUses && Date.parse(i.expiresAt) > (nowMs ?? 0));

  return (
    <>
      <Header title="Équipe et accès" />
      {resto && <p className="-mt-3 mb-4 text-sm font-semibold text-mute">{resto.nom}</p>}
      {error && <p role="alert" className="mb-4 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}

      <section className={card} aria-label="Inviter">
        <h2 className={h2}>Inviter quelqu&apos;un</h2>
        <p className="mb-2 text-sm font-bold text-mute">Rôle</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {(["caissier", "responsable"] as const).map((r) => (
            <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className={chip(role === r)}>{roleName(r)}</button>
          ))}
        </div>
        <p className="mb-2 text-sm font-bold text-mute">Valable</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {[1, 7, 30].map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={chip(days === d)}>{d === 1 ? "24 h" : `${d} jours`}</button>
          ))}
        </div>
        <p className="mb-2 text-sm font-bold text-mute">Pour</p>
        <div className="mb-4 flex flex-wrap gap-2">
          {[1, 5, 20].map((u) => (
            <button key={u} type="button" aria-pressed={uses === u} onClick={() => setUses(u)} className={chip(uses === u)}>{u === 1 ? "1 personne" : `${u} personnes`}</button>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={() => void create()} className="min-h-14 w-full rounded-full bg-pink text-lg font-extrabold text-white shadow-pop disabled:opacity-50">+ Créer un code</button>

        {fresh && (
          <div className="mt-4 rounded-3xl bg-pink-soft p-4 text-center" role="status">
            <p className="text-sm font-bold text-pink-deep">Code {roleName(fresh.role).toLowerCase()} · {days === 1 ? "24 h" : `${days} jours`}</p>
            <p className="my-2 select-all text-4xl font-extrabold tracking-[0.15em]">{prettyCode(fresh.code)}</p>
            <p className="mb-3 text-[13px] text-ink/80">La personne crée son compte avec ce code (ou touche le lien) : elle arrive directement dans ton resto.</p>
            <button type="button" onClick={() => void share(fresh.code)} className="min-h-12 w-full rounded-full bg-ink text-base font-extrabold text-white">📤 Partager le lien</button>
          </div>
        )}

        {active.length > 0 && (
          <>
            <h3 className="mb-2 mt-5 text-sm font-extrabold">Codes en cours ({active.length})</h3>
            <ul className="space-y-2">
              {active.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-canvas px-3 py-2">
                  <span>
                    <span className="block font-extrabold tracking-wider">{prettyCode(i.code)}</span>
                    <span className="block text-[12px] text-mute">{roleName(i.role)} · {i.uses}/{i.maxUses} · jusqu&apos;au {day(i.expiresAt)}</span>
                  </span>
                  <span className="flex gap-2">
                    <button type="button" onClick={() => void share(i.code)} className={small}>📤</button>
                    <button type="button" disabled={busy} onClick={() => void act(() => revokeInvitation(i.id), "🚫 Code annulé")} className={`${small} text-pink-deep`}>Annuler</button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {resto?.slug && (
        <section className={card} aria-label="Installer l'app">
          <h2 className={h2}>Installer l&apos;app</h2>
          <p className="mb-3 text-sm text-mute">Ce lien installe l&apos;app avec le nom et l&apos;icône de {resto.nom}.</p>
          <button type="button" onClick={() => void shareInstall()} className="min-h-12 w-full rounded-full border-2 border-pink text-base font-extrabold text-pink-deep">📲 Partager le lien d&apos;installation</button>
        </section>
      )}

      <section className={card} aria-label="Membres">
        <h2 className={h2}>Membres ({members.filter((m) => m.actif).length})</h2>
        <ul className="space-y-3">
          {members.map((m) => (
            <li key={m.userId} className={`rounded-2xl border-2 border-line p-3 ${m.actif ? "" : "opacity-60"}`}>
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-[17px] font-extrabold">{m.prenom}{m.moi ? " (toi)" : ""}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${m.role === "responsable" ? "bg-ink text-white" : "bg-pink-soft text-pink-deep"}`}>{roleName(m.role)}</span>
                {!m.actif && <span className="rounded-full bg-line px-2 py-0.5 text-[11px] font-bold">Retiré</span>}
              </p>
              <p className="text-[13px] text-mute">{m.email}</p>
              {!m.moi && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.actif && (
                    <button type="button" disabled={busy} onClick={() => void act(() => setMemberRole(m.userId, m.role === "responsable" ? "caissier" : "responsable"), "✅ Rôle changé")} className={small}>
                      {m.role === "responsable" ? "Passer caissier" : "Passer responsable"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (m.actif ? window.confirm(`Retirer ${m.prenom} de l'équipe ? Son historique reste ; tu peux le réintégrer.`) : true) && void act(() => setMemberActive(m.userId, !m.actif), m.actif ? "👋 Retiré de l'équipe" : "✅ Réintégré")}
                    className={`${small} ${m.actif ? "text-pink-deep" : ""}`}
                  >
                    {m.actif ? "Retirer" : "Réintégrer"}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {resto && (
        <section className={card} aria-label="Inscription">
          <h2 className={h2}>Inscription sans code</h2>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[15px] font-semibold">N&apos;importe qui peut créer un compte et rejoindre {resto.nom} sans code</p>
            <Switch checked={resto.inscriptionLibre} label="Inscription sans code" onChange={(on) => void act(() => setOpenSignup(on), on ? "Inscription sans code activée" : "🔒 Code obligatoire")} />
          </div>
          <p className="mt-2 text-[13px] text-mute">Conseillé : désactive-la et donne un code à chaque nouvel employé.</p>
        </section>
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
