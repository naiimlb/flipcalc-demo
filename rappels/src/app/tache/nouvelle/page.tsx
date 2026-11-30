"use client";

import { ManagerOnly } from "@/components/RoleGate";
import { TaskForm } from "@/components/TaskForm";

export default function NewTaskPage() {
  return (
    <ManagerOnly>
      <TaskForm />
    </ManagerOnly>
  );
}
