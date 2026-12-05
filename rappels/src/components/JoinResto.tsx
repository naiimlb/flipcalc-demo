"use client";

import { useState } from "react";
import { checkInvitation, isCodeShape, joinWithCode, normalizeCode, prettyCode, type InvitationCheck } from "@/lib/team-admin";

const roleLabel = (r: string) => (r === "responsable" ? "responsable" : "caissier");

/**
 * Rejoindre un resto avec le code donné par son responsable. Sert à l'écran « aucun resto » (nouvel employé), à la page
 * /rejoindre (lien d'invitation, compte déjà créé) et dans Réglages (2e resto).
 */
export function JoinResto({ initialCode = "", onJoined }: { initialCode?: string; onJoined?: () => void }) {
  const [code, setCode] = useState(prettyCode(normalizeCode(initialCode)));
  const [check, setCheck] = useState<InvitationCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isCodeShape(code)) return setError("Le code fait 8 caractères (lettres et chiffres).");
    setBusy(true);
    try {
      const r = await checkInvitation(code);
      setCheck(r);
      if (!r.ok) setError("Ce code n'est pas valable (expiré, déjà utilisé ou mal recopié). Demande-en un nouveau à ton responsable.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Réessaie.");
    }
    setBusy(false);
  }

  async function join() {
    setBusy(true);
    setError("");
    try {
      const r = await joinWithCode(code);
      if (!r.ok) {
        setCheck(null);
        setError("Ce code n'est plus valable. Demande-en un nouveau à ton responsable.");
        setBusy(false);
        return;
      }
      onJoined?.();
      window.location.replace("/"); // on recharge tout : nouveau resto, nouvelles tâches, nouvelles couleurs
    } catch (err) {
      setError(err instanceof Error ? err.message : "Réessaie.");
      setBusy(false);
    }
  }

  if (check?.ok) {
    return (
      <div className="space-y-3">
        <div className="rounded-3xl bg-pink-soft p-4 text-center">
          <p className="text-3xl font-extrabold text-pink-deep">{check.sigle}</p>
          <p className="mt-1 text-lg font-extrabold">{check.resto}</p>
          <p className="text-[15px] font-semibold text-ink/80">Tu rejoins l&apos;équipe comme {roleLabel(check.role)}.</p>
        </div>
        {error && <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void join()} className="min-h-14 w-full rounded-full bg-pink text-lg font-extrabold text-white shadow-pop disabled:opacity-50">
          {busy ? "Un instant…" : `Rejoindre ${check.resto}`}
        </button>
        <button type="button" disabled={busy} onClick={() => setCheck(null)} className="min-h-12 w-full rounded-full border-2 border-ink/15 bg-white text-base font-bold">Autre code</button>
      </div>
    );
  }

  return (
    <form onSubmit={verify} noValidate className="space-y-3">
      <label htmlFor="join-code" className="block text-sm font-extrabold uppercase tracking-wide">Code d&apos;invitation</label>
      <input
        id="join-code"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        autoCapitalize="characters"
        autoComplete="one-time-code"
        spellCheck={false}
        placeholder="XXXX-XXXX"
        maxLength={12}
        className="min-h-14 w-full rounded-2xl border-2 border-line bg-white px-4 text-center text-2xl font-extrabold tracking-[0.2em] focus:border-pink"
      />
      {error && <p role="alert" className="rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">{error}</p>}
      <button type="submit" disabled={busy} className="min-h-14 w-full rounded-full bg-pink text-lg font-extrabold text-white shadow-pop disabled:opacity-50">
        {busy ? "Vérification…" : "Vérifier le code"}
      </button>
    </form>
  );
}
