"use client";

import { Smartphone } from "lucide-react";
import { useState } from "react";
import { useInstallState } from "@/lib/install";

const KEY = "hb-install-hint-dismissed";

/**
 * Sur iPhone, dans Safari : la session de Safari n'est PAS partagée avec l'app installée sur l'écran d'accueil.
 * Il faut donc ajouter l'app puis se connecter depuis l'icône pour rester connecté durablement.
 */
export function InstallHint({ dismissible = false }: { dismissible?: boolean }) {
  const install = useInstallState();
  const [hidden, setHidden] = useState(() => {
    if (!dismissible) return false;
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  if (!install || !install.ios || install.standalone || hidden) return null;
  return (
    <section role="note" className="mb-5 flex gap-3 rounded-control border border-hairline-strong bg-surface-2 p-3">
      <Smartphone aria-hidden size={20} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent-ink" />
      <div className="min-w-0 flex-1">
      <p className="text-small font-medium text-fg">Pour rester connecté</p>
      <p className="mt-1 text-small text-muted">
        Ajoute l&apos;app à ton écran d&apos;accueil (<b>Partager</b> puis <b>Sur l&apos;écran d&apos;accueil</b>), puis connecte-toi depuis l&apos;app pour rester connecté.
      </p>
      {dismissible && (
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(KEY, "1");
            } catch {
              /* ignoré */
            }
            setHidden(true);
          }}
          className="mt-2 min-h-11 rounded-control border border-hairline-strong px-4 text-small font-medium text-fg hover:bg-surface"
        >
          J&apos;ai compris
        </button>
      )}
      </div>
    </section>
  );
}
