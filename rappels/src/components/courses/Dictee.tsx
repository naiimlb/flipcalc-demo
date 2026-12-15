"use client";

import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { IconButton } from "@/components/ui";
import { showToast } from "@/lib/toast";

type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error?: string }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void };
type RecCtor = new () => Rec;
const ctor = (): RecCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** Bouton micro : dicte un produit en français (« deux kilos de tomates »). Absent là où le téléphone ne sait pas dicter : le clavier garde son propre micro. */
export function MicButton({ onText, label = "Dicter", className = "" }: { onText: (texte: string) => void; label?: string; className?: string }) {
  const [ok, setOk] = useState(false);
  const [ecoute, setEcoute] = useState(false);
  const rec = useRef<Rec | null>(null);
  useEffect(() => { void Promise.resolve().then(() => setOk(ctor() !== null)); return () => rec.current?.stop(); }, []);
  if (!ok) return null;
  const toggle = () => {
    if (ecoute) { rec.current?.stop(); return; }
    const R = ctor();
    if (!R) return;
    const r = new R();
    r.lang = "fr-FR";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => { const t = e.results[0]?.[0]?.transcript?.trim(); if (t) onText(t); };
    r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") showToast("Micro refusé : autorise-le dans les réglages du téléphone", ""); else if (e.error !== "aborted" && e.error !== "no-speech") showToast("Dictée impossible pour le moment", ""); };
    r.onend = () => setEcoute(false);
    rec.current = r;
    setEcoute(true);
    try { r.start(); } catch { setEcoute(false); }
  };
  return <IconButton icon={Mic} label={ecoute ? "Arrêter la dictée" : label} aria-pressed={ecoute} onClick={toggle} className={`press border bg-surface ${ecoute ? "border-accent text-accent-ink" : "border-hairline-strong"} ${className}`} />;
}
