"use client";

import { useRouter } from "next/navigation";
import { CornerDownLeft, ListChecks, Monitor, Moon, Plus, Sun } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type LucideIcon } from "@/components/ui";
import { navGroups } from "@/components/nav";
import { useCoursesInfo } from "@/lib/courses-data";
import { useStockInfo } from "@/lib/stock-data";
import { useAppState } from "@/lib/store";
import { setThemePref } from "@/lib/use-theme";

type Entry = { id: string; group: string; label: string; hint?: string; icon: LucideIcon; run: () => void };

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Recherche globale (Ctrl/⌘ K) : pages du menu, tâches du resto (déjà chargées, aucune requête) et actions. Tout se fait au clavier. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const app = useAppState();
  const stock = useStockInfo(app?.profile.restoId);
  const courses = useCoursesInfo(app?.profile.restoId);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const entries = useMemo<Entry[]>(() => {
    if (!app) return [];
    const go = (href: string) => () => router.push(href);
    const manager = app.profile.role === "responsable";
    const out: Entry[] = [];
    if (manager) out.push({ id: "a-new", group: "Actions", label: "Nouvelle tâche", icon: Plus, run: go("/tache/nouvelle") });
    out.push(
      { id: "a-dark", group: "Actions", label: "Thème sombre", icon: Moon, run: () => setThemePref("dark") },
      { id: "a-light", group: "Actions", label: "Thème clair", icon: Sun, run: () => setThemePref("light") },
      { id: "a-sys", group: "Actions", label: "Thème de l'appareil", icon: Monitor, run: () => setThemePref("system") },
    );
    for (const g of navGroups(app.profile.role, stock?.actif === true, courses?.actif === true)) for (const it of g.items) out.push({ id: `p-${it.href}`, group: "Pages", label: it.label, hint: g.title, icon: it.icon, run: go(it.href) });
    if (manager) for (const t of app.tasks) out.push({ id: `t-${t.id}`, group: "Tâches", label: t.title, hint: t.category, icon: ListChecks, run: go(`/taches/${t.id}`) });
    return out;
  }, [app, stock?.actif, courses?.actif, router]);

  const results = useMemo(() => {
    const n = norm(q.trim());
    const found = n ? entries.filter((e) => norm(`${e.label} ${e.hint ?? ""}`).includes(n)) : entries.filter((e) => e.group !== "Tâches");
    return found.slice(0, 30);
  }, [entries, q]);

  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [cursor, results]);

  const choose = (e: Entry | undefined) => {
    if (!e) return;
    onClose();
    e.run();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[cursor]);
    }
  };

  if (typeof document === "undefined") return null;
  let lastGroup = "";
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-3 pt-[8vh] md:pt-[14vh]" role="dialog" aria-modal="true" aria-label="Recherche" onKeyDown={onKey}>
      <div className="sheet-backdrop absolute inset-0 bg-[var(--overlay)]" onClick={onClose} />
      <div className="sheet-panel relative w-full max-w-xl overflow-hidden rounded-dialog border border-hairline bg-surface shadow-float">
        <input
          ref={input}
          value={q}
          onChange={(e) => (setQ(e.target.value), setCursor(0))}
          placeholder="Rechercher une page, une tâche, une action…"
          aria-label="Rechercher"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          autoComplete="off"
          spellCheck={false}
          className="h-12 w-full border-b border-hairline bg-transparent px-4 text-[16px] text-fg placeholder:text-subtle focus:outline-none md:text-body"
        />
        <ul id="palette-list" ref={list} role="listbox" className="max-h-[50dvh] overflow-y-auto p-2">
          {results.length === 0 && <li className="px-3 py-6 text-center text-body text-muted">Aucun résultat pour « {q} ».</li>}
          {results.map((r, i) => {
            const head = r.group !== lastGroup ? r.group : null;
            lastGroup = r.group;
            return (
              <li key={r.id} role="presentation">
                {head && <p className="px-3 pb-1 pt-2 text-caption font-medium uppercase tracking-wider text-subtle">{head}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === cursor}
                  onMouseMove={() => setCursor(i)}
                  onClick={() => choose(r)}
                  className={`flex min-h-control w-full items-center gap-3 rounded-control px-3 text-left text-body ${i === cursor ? "bg-surface-2 text-fg" : "text-muted"}`}
                >
                  <Icon icon={r.icon} className={i === cursor ? "text-accent-ink" : ""} />
                  <span className="min-w-0 flex-1 break-words">{r.label}</span>
                  {r.hint && <span className="shrink-0 text-caption text-subtle">{r.hint}</span>}
                  {i === cursor && <Icon icon={CornerDownLeft} size={14} className="text-subtle" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
