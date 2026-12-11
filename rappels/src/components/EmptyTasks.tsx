import { ListChecks, Plus } from "lucide-react";
import { ButtonLink, EmptyState } from "@/components/ui";

/** Écran vide : aucune tâche. Aucune tâche toute faite n'est proposée, on invite seulement à en créer une. */
export function EmptyTasks({ fab = true }: { fab?: boolean }) {
  return (
    <>
      <EmptyState icon={ListChecks} title="Aucune tâche pour l'instant" text="Crée la première : elle arrivera aux équipes d'après leur planning.">
        <ButtonLink href="/tache/nouvelle" variant="primary" icon={Plus}>Créer une tâche</ButtonLink>
      </EmptyState>
      {fab && (
        <ButtonLink
          href="/tache/nouvelle"
          variant="primary"
          aria-label="Ajouter une tâche"
          className="fixed bottom-24 right-4 z-20 !size-14 !rounded-full !p-0 md:hidden"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <Plus size={24} strokeWidth={1.5} aria-hidden />
        </ButtonLink>
      )}
    </>
  );
}
