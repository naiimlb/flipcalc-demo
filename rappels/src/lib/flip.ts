"use client";

import { useLayoutEffect, useRef } from "react";
import { cssMs } from "./splash";

/**
 * Liste fluide : quand une carte est ajoutée, supprimée ou déplacée, les autres GLISSENT à leur nouvelle place au lieu de sauter
 * (technique « FLIP » : transform uniquement). À poser sur le conteneur ; chaque enfant direct porte data-flip="<clé stable>".
 */
export function useFlip<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const before = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = cssMs("--dur-base", 220);
    const next = new Map<string, number>();
    root.querySelectorAll<HTMLElement>(":scope > [data-flip]").forEach((el) => {
      const key = el.dataset.flip!;
      const top = el.getBoundingClientRect().top + window.scrollY; // position dans la page : un défilement n'est pas un déplacement
      next.set(key, top);
      const was = before.current.get(key);
      if (was !== undefined && !reduce && duration > 1 && Math.abs(was - top) > 1 && typeof el.animate === "function") {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      }
    });
    before.current = next;
  });
  return ref;
}
