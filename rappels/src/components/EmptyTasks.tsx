import Link from "next/link";

/** Écran vide : aucune tâche. Aucune tâche toute faite n'est proposée, on invite seulement à en créer une. */
export function EmptyTasks({ fab = true }: { fab?: boolean }) {
  return (
    <>
    <div className="rounded-3xl bg-white p-6 text-center shadow-card" role="status">
      <p className="text-lg font-extrabold leading-snug">Aucune tâche pour l&apos;instant.</p>
      <p className="mt-1 text-[15px] font-medium text-mute">Appuie sur + pour en créer une.</p>
      <Link
        href="/tache/nouvelle"
        className="mt-5 flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-pink text-xl font-extrabold text-white shadow-pop active:scale-[0.98]"
      >
        <span aria-hidden className="text-3xl font-light leading-none">+</span> Créer une tâche
      </Link>
    </div>
    {fab && (
      <Link
        href="/tache/nouvelle"
        aria-label="Ajouter une tâche"
        className="fixed bottom-24 right-4 z-20 flex size-14 items-center justify-center rounded-full bg-pink text-white shadow-pop active:scale-95"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        <span aria-hidden className="text-4xl font-light leading-none">+</span>
      </Link>
    )}
    </>
  );
}
