"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { navGroups } from "@/components/nav";
import { Sheet } from "@/components/Sheet";
import { useCoursesInfo } from "@/lib/courses-data";
import { useStockInfo } from "@/lib/stock-data";
import { useAppState } from "@/lib/store";

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

/**
 * Raccourcis clavier (style Linear) : Ctrl/⌘ K ou « / » = recherche ; « g » puis une lettre = aller à une page ; « n » = nouvelle tâche
 * (responsable) ; « ? » = la liste. Désactivés pendant la saisie et quand une fenêtre est ouverte.
 */
export function useGlobalShortcuts(enabled: boolean, openSearch: () => void, openHelp: () => void) {
  const router = useRouter();
  const app = useAppState();
  const stock = useStockInfo(app?.profile.restoId);
  const courses = useCoursesInfo(app?.profile.restoId);
  const role = app?.profile.role;
  const pendingG = useRef<number>(0);
  useEffect(() => {
    if (!enabled || !role) return;
    const keys = new Map<string, string>();
    for (const g of navGroups(role, stock?.actif === true, courses?.actif === true)) for (const it of g.items) if (it.key) keys.set(it.key, it.href);
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        return openSearch();
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      if (k === "/") return (e.preventDefault(), openSearch());
      if (e.key === "?") return openHelp();
      if (Date.now() - pendingG.current < 1000) {
        pendingG.current = 0;
        const href = keys.get(k);
        if (href) router.push(href);
        return;
      }
      if (k === "g") pendingG.current = Date.now();
      else if (k === "n" && role === "responsable") router.push("/tache/nouvelle");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, role, stock?.actif, courses?.actif, router, openSearch, openHelp]);
}

/** Fenêtre « Raccourcis clavier ». */
export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const app = useAppState();
  const stock = useStockInfo(app?.profile.restoId);
  const courses = useCoursesInfo(app?.profile.restoId);
  const role = app?.profile.role ?? "caissier";
  const pages = navGroups(role, stock?.actif === true, courses?.actif === true).flatMap((g) => g.items).filter((i) => i.key);
  const row = (keys: string[], label: string) => (
    <li key={label} className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-body text-fg">{label}</span>
      <span className="flex gap-1">{keys.map((k) => <kbd key={k} className="min-w-6 rounded border border-hairline-strong bg-surface-2 px-1.5 py-0.5 text-center text-caption text-muted">{k}</kbd>)}</span>
    </li>
  );
  return (
    <Sheet label="Raccourcis clavier" onClose={onClose}>
      <h2 className="mb-3 text-heading font-semibold">Raccourcis clavier</h2>
      <ul className="divide-y divide-hairline">
        {row(["Ctrl", "K"], "Rechercher")}
        {row(["/"], "Rechercher")}
        {role === "responsable" && row(["N"], "Nouvelle tâche")}
        {pages.map((p) => row(["G", p.key!.toUpperCase()], p.label))}
        {row(["?"], "Cette liste")}
      </ul>
    </Sheet>
  );
}
