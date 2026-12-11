"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { JoinResto } from "@/components/JoinResto";
import { Card, PageHeader } from "@/components/ui";

/** Lien d'invitation ouvert avec un compte déjà connecté : rejoindre ce resto (il devient le resto actif). */
function Join() {
  const code = useSearchParams().get("code") ?? "";
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Rejoindre un resto" subtitle="Entre le code donné par le responsable. Tu gardes tes autres restos : tu passes de l'un à l'autre dans Réglages." />
      <Card>
        <JoinResto initialCode={code} />
      </Card>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <Join />
    </Suspense>
  );
}
