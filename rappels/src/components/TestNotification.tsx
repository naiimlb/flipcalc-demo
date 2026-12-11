"use client";

import { Bell } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { buildNotification, sendLocalNotification } from "@/lib/notify";
import type { Task } from "@/lib/types";

/** Bouton « Tester la notification » : bandeau dans l'app + notif système si autorisée. */
export function TestNotification({ task }: { task: Task | undefined }) {
  const [waiting, setWaiting] = useState(false);

  function run() {
    if (waiting) return;
    setWaiting(true);
    // 5 s pour pouvoir verrouiller l'iPhone ou quitter l'app et voir la vraie notification.
    setTimeout(() => {
      // Sans tâche : une simple notification de test (aucune tâche n'est inventée).
      void sendLocalNotification(task ? buildNotification(task, "test") : { title: "🔔 Notification de test", body: "Si tu lis ça, les notifications marchent." });
      setWaiting(false);
    }, 5_000);
  }

  return (
    <div>
      <Button variant="primary" full icon={Bell} onClick={run} disabled={waiting} className="!min-h-12">
        {waiting ? "Ça arrive dans 5 s…" : "Tester la notification"}
      </Button>
      <p className="mt-2 text-center text-small text-subtle">
        Envoyée dans 5 s : verrouille ton iPhone ou quitte l&apos;app pour la voir comme en vrai.
      </p>
    </div>
  );
}
