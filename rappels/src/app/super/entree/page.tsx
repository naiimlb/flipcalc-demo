"use client";

import { useState } from "react";
import { AuthShell, ErrorMessage, inputCls, primaryBtn } from "@/components/AuthShell";
import { signOut, useAuth } from "@/lib/auth";
import { enterWithCode, reloadTo } from "@/lib/super-data";

/** Entrée de l'espace super admin : un code d'accès, vérifié par le serveur. Aucune page de resto n'y mène. */
export default function SuperEntryPage() {
  const auth = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!code) return setError("Écris ton code d'accès.");
    setBusy(true);
    setError("");
    const r = await enterWithCode(code);
    if (r.ok) {
      reloadTo("/super"); // rechargement complet : la session toute neuve est lue proprement
      return;
    }
    setCode("");
    setError(r.message);
    setBusy(false);
  }

  // Un compte de resto est connecté sur cet appareil : l'entrée remplacerait sa session. On le prévient d'abord.
  if (auth.status === "signedIn" && auth.profile.superAdmin !== true) {
    return (
      <AuthShell title="Super admin" neutral={false}>
        <p className="text-[15px] font-medium text-mute">Tu es connecté sur un compte de resto. Déconnecte-toi d&apos;abord.</p>
        <button type="button" onClick={() => void signOut()} className={`${primaryBtn} mt-6`}>Me déconnecter</button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Super admin" hint="Accès réservé." neutral={false}>
      <form onSubmit={submit} noValidate className="space-y-3">
        <label htmlFor="admin-code" className="block text-sm font-semibold text-mute">Code d&apos;accès</label>
        <input
          id="admin-code"
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={64}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-label="Code d'accès"
          className={inputCls}
          autoFocus
        />
        <ErrorMessage message={error} />
        <button type="submit" disabled={busy} className={`${primaryBtn} mt-2`}>{busy ? "Vérification…" : "Entrer"}</button>
      </form>
    </AuthShell>
  );
}
