"use client";

import { useState } from "react";
import { Alert, Button } from "@/components/ui";
import { Lab } from "@/components/stock/bits";
import { inputClass } from "@/components/ui";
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
        <div className="rounded-card border border-accent/40 bg-accent-soft p-4 text-center">
          <p className="text-display font-semibold text-accent-ink">{check.sigle}</p>
          <p className="mt-1 text-heading font-semibold text-fg">{check.resto}</p>
          <p className="text-body text-muted">Tu rejoins l&apos;équipe comme {roleLabel(check.role)}.</p>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <Button variant="primary" full disabled={busy} onClick={() => void join()}>
          {busy ? "Un instant…" : `Rejoindre ${check.resto}`}
        </Button>
        <Button variant="secondary" full disabled={busy} onClick={() => setCheck(null)}>Autre code</Button>
      </div>
    );
  }

  return (
    <form onSubmit={verify} noValidate className="space-y-3">
      <Lab htmlFor="join-code">Code d&apos;invitation</Lab>
      <input
        id="join-code"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        autoCapitalize="characters"
        autoComplete="one-time-code"
        spellCheck={false}
        placeholder="XXXX-XXXX"
        maxLength={12}
        className={`${inputClass} tnum !min-h-14 text-center !text-[22px] font-semibold tracking-[0.2em]`}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" variant="primary" full disabled={busy}>
        {busy ? "Vérification…" : "Vérifier le code"}
      </Button>
    </form>
  );
}
