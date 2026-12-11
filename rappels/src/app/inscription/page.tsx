"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { InstallHint } from "@/components/InstallHint";
import { AuthShell, ErrorMessage, inputCls, linkBtn, primaryBtn } from "@/components/AuthShell";
import { PasswordInput } from "@/components/PasswordInput";
import { Alert, Button } from "@/components/ui";
import { signUp } from "@/lib/auth";
import { checkInvitation, isCodeShape, normalizeCode, prettyCode, type InvitationCheck } from "@/lib/team-admin";
import { cleanPrenom, isEmail, isPassword, isPrenom, MIN_PASSWORD, normalizeEmail } from "@/lib/validate";

const STEPS = 4;

/** Création de compte : une seule question par écran. D'abord le code d'invitation du resto (lien : déjà rempli). */
function Signup() {
  const urlCode = useSearchParams().get("code") ?? "";
  const [step, setStep] = useState(0);
  const [code, setCode] = useState(prettyCode(normalizeCode(urlCode)));
  const [invite, setInvite] = useState<InvitationCheck | null>(null);
  const [prenom, setPrenom] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const go = (n: number) => {
    setError("");
    setStep(n);
  };

  // Lien d'invitation : le code est vérifié tout de suite, on passe directement au prénom s'il est bon.
  useEffect(() => {
    if (!isCodeShape(urlCode)) return;
    let alive = true;
    checkInvitation(urlCode).then((r) => {
      if (!alive) return;
      setInvite(r);
      if (r.ok) setStep(1);
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [urlCode]);

  async function verifyCode() {
    if (!isCodeShape(code)) return setError("Le code fait 8 caractères (lettres et chiffres).");
    setBusy(true);
    const r = await checkInvitation(code).catch(() => null);
    setBusy(false);
    if (!r) return setError("Pas de réseau : réessaie dans un instant.");
    setInvite(r);
    if (!r.ok) return setError("Ce code n'est pas valable (expiré, déjà utilisé ou mal recopié).");
    go(1);
  }

  async function next(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (step === 0) return verifyCode();
    if (step === 1) return isPrenom(cleanPrenom(prenom)) ? go(2) : setError("Écris ton prénom (30 caractères maximum).");
    if (step === 2) return isEmail(normalizeEmail(email)) ? go(3) : setError("Cet email n'a pas l'air valide.");
    if (!isPassword(password)) return setError(`Mot de passe trop court : ${MIN_PASSWORD} caractères minimum.`);
    setBusy(true);
    const r = await signUp(cleanPrenom(prenom), normalizeEmail(email), password, invite?.ok ? normalizeCode(code) : undefined);
    setBusy(false);
    if (!r.ok) {
      if (r.message.startsWith("Cet email")) go(2);
      return setError(r.message);
    }
    if (r.needsConfirmation) setConfirm(true); // sinon : connecté, la redirection vers l'accueil se fait toute seule
  }

  const titles = ["Ton code d'invitation", "Ton prénom", "Ton email", "Ton mot de passe"];
  const hints = ["Ton responsable te le donne : il te rattache à ton restaurant.", "C'est comme ça que l'app te dira bonjour.", "Il te servira à te connecter.", `${MIN_PASSWORD} caractères minimum.`];

  if (confirm) {
    return (
      <AuthShell title="Vérifie tes mails" footer={<Link href="/connexion" className={linkBtn}>Aller à la connexion</Link>}>
        <div className="flex items-start gap-3 rounded-card border border-hairline bg-surface-2 p-4">
          <MailCheck aria-hidden size={20} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent-ink" />
          <div>
            <p className="text-heading font-semibold text-fg">Compte créé</p>
            <p className="mt-1 text-body text-muted">On t&apos;a envoyé un lien de confirmation. Clique dessus (regarde aussi tes spams), puis connecte-toi.</p>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={titles[step]!}
      hint={hints[step]}
      footer={<Link href="/connexion" className={linkBtn}>J&apos;ai déjà un compte</Link>}
    >
      <InstallHint />
      <div className="mb-5 flex items-center gap-2" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step + 1} aria-label={`Étape ${step + 1} sur ${STEPS}`}>
        {Array.from({ length: STEPS }, (_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-accent" : "bg-surface-2"}`} />
        ))}
      </div>

      <form onSubmit={next} noValidate className="space-y-3" key={step}>
        {invite?.ok && step > 0 && (
          <Alert tone="ok">Tu rejoins {invite.resto} comme {invite.role === "responsable" ? "responsable" : "caissier"}.</Alert>
        )}
        {step === 0 && (
          <input value={code} onChange={(e) => (setCode(e.target.value.toUpperCase()), setInvite(null))} autoFocus autoCapitalize="characters" autoComplete="one-time-code" spellCheck={false} placeholder="XXXX-XXXX" aria-label="Code d'invitation" maxLength={12} className={`${inputCls} tnum text-center text-title font-semibold tracking-[0.2em] md:text-title`} />
        )}
        {step === 1 && (
          <input value={prenom} onChange={(e) => setPrenom(e.target.value)} autoFocus autoComplete="given-name" placeholder="Prénom" aria-label="Ton prénom" maxLength={30} className={inputCls} />
        )}
        {step === 2 && (
          <input type="email" inputMode="email" autoCapitalize="none" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus placeholder="email@exemple.fr" aria-label="Ton email" className={inputCls} />
        )}
        {step === 3 && <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" label="Mot de passe" autoFocus />}
        <ErrorMessage message={error} />
        <button type="submit" disabled={busy} className={`${primaryBtn} mt-2`}>
          {busy ? "Un instant…" : step === STEPS - 1 ? "Créer mon compte" : "Continuer"}
        </button>
        {step === 0 && (
          <Button variant="ghost" full onClick={() => (setInvite(null), setCode(""), go(1))}>
            Je n&apos;ai pas de code
          </Button>
        )}
        {step > 0 && (
          <Button variant="secondary" full onClick={() => go(step - 1)}>
            Retour
          </Button>
        )}
      </form>
    </AuthShell>
  );
}

export default function SignupPage() {
  return (
    <Suspense>
      <Signup />
    </Suspense>
  );
}
