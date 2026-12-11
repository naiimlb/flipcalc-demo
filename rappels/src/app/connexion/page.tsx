"use client";

import Link from "next/link";
import { useState } from "react";
import { InstallHint } from "@/components/InstallHint";
import { AuthShell, ErrorMessage, inputCls, linkBtn, primaryBtn } from "@/components/AuthShell";
import { PasswordInput } from "@/components/PasswordInput";
import { signIn } from "@/lib/auth";
import { enterWithCode, reloadTo } from "@/lib/super-data";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Entrée « Admin » : un code d'accès, vérifié par le serveur. Le code seul ne donne accès à rien tant que la session n'est pas ouverte.
  const [adminOpen, setAdminOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (codeBusy) return;
    if (!code) return setCodeError("Écris ton code d'accès.");
    setCodeBusy(true);
    setCodeError("");
    const r = await enterWithCode(code);
    if (r.ok) {
      reloadTo("/super"); // rechargement complet : la session toute neuve est lue proprement
      return;
    }
    setCode("");
    setCodeError(r.message);
    setCodeBusy(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return setError("Écris ton email et ton mot de passe.");
    setBusy(true);
    setError("");
    const r = await signIn(email, password);
    if (!r.ok) {
      setError(r.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Connexion"
      hint="Retrouve tes tâches et tes rappels."
      footer={
        <>
          <Link href="/mot-de-passe-oublie" className={linkBtn}>Mot de passe oublié ?</Link>
          <Link href="/inscription" className={linkBtn}>Pas de compte ? Créer mon compte</Link>
          <button type="button" onClick={() => setAdminOpen((o) => !o)} aria-expanded={adminOpen} className={`${linkBtn} mt-2 text-mute`}>Admin</button>
          {adminOpen && (
            <form onSubmit={submitCode} noValidate className="mt-2 w-full space-y-3 rounded-3xl bg-white p-4 shadow-card">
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
              <ErrorMessage message={codeError} />
              <button type="submit" disabled={codeBusy} className={primaryBtn}>{codeBusy ? "Vérification…" : "Entrer"}</button>
            </form>
          )}
        </>
      }
    >
      <InstallHint />
      <form onSubmit={submit} noValidate className="space-y-3">
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Ton email"
          aria-label="Ton email"
          className={inputCls}
        />
        <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" label="Ton mot de passe" />
        <ErrorMessage message={error} />
        <button type="submit" disabled={busy} className={`${primaryBtn} mt-2`}>
          {busy ? "Connexion…" : "Me connecter"}
        </button>
      </form>
    </AuthShell>
  );
}
