"use client";

import { MissionForm } from "@/components/MissionForm";
import { ManagerOnly } from "@/components/RoleGate";

export default function NewMissionPage() {
  return (
    <ManagerOnly>
      <MissionForm />
    </ManagerOnly>
  );
}
