"use client";

import { SearchX } from "lucide-react";
import { use } from "react";
import { ManagerOnly } from "@/components/RoleGate";
import { Skeleton } from "@/components/Skeleton";
import { TaskForm } from "@/components/TaskForm";
import { ButtonLink, EmptyState } from "@/components/ui";
import { useAppState } from "@/lib/store";

export default function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const state = useAppState();
  if (!state) return <Skeleton />;
  const task = state.tasks.find((t) => t.id === id);
  if (!task) {
    return (
      <div className="max-w-[720px]">
        <EmptyState icon={SearchX} title="Tâche introuvable" text="Elle a peut-être été supprimée.">
          <ButtonLink href="/" variant="primary">Retour</ButtonLink>
        </EmptyState>
      </div>
    );
  }
  return (
    <ManagerOnly>
      <TaskForm initial={task} />
    </ManagerOnly>
  );
}
