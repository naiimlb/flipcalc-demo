"use client";

import { useState } from "react";

/**
 * Montant dont les chiffres DÉFILENT quand la valeur change (court, transform uniquement).
 * Le texte lisible (lecteurs d'écran, copie) reste le montant complet : l'animation est purement visuelle.
 * Les colonnes sont alignées par la droite : quand le nombre gagne un chiffre, les autres ne sautent pas.
 */
export function RollingNumber({ text }: { text: string }) {
  const chars = [...text];
  return (
    <span className="inline-flex items-center align-bottom tabular-nums leading-none tracking-normal">
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex items-center">
        {chars.map((c, i) => {
          const fromEnd = chars.length - 1 - i; // clé stable : la colonne des unités reste la même
          if (!/[0-9]/.test(c)) return <span key={`s${fromEnd}`} className="inline-block whitespace-pre leading-none">{c}</span>;
          const d = Number(c);
          return (
            <span key={`d${fromEnd}`} className="inline-block h-[1em] overflow-hidden leading-none">
              <span className="flex flex-col transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)]" style={{ transform: `translateY(-${d * 10}%)` }}>
                {Array.from({ length: 10 }, (_, n) => (
                  <span key={n} className="block h-[1em] leading-none">{n}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

/**
 * Bref surlignage d'accent quand `value` change (pas au premier affichage). À poser dans un parent « relative » :
 * le voile s'efface tout seul et ne bloque pas les touches.
 */
export function FlashOnChange({ value }: { value: string | number }) {
  const [prev, setPrev] = useState(value);
  const [n, setN] = useState(0);
  if (value !== prev) {
    setPrev(value);
    setN(n + 1);
  }
  return n > 0 ? <span key={n} aria-hidden className="veil absolute -inset-x-1 inset-y-0.5 rounded-control bg-accent-soft" /> : null;
}
