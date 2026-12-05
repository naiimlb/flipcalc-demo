"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Header } from "@/components/Header";
import { JoinResto } from "@/components/JoinResto";

/** Lien d'invitation ouvert avec un compte déjà connecté : rejoindre ce resto (il devient le resto actif). */
function Join() {
  const code = useSearchParams().get("code") ?? "";
  return (
    <>
      <Header title="Rejoindre un resto" />
      <p className="-mt-2 mb-4 text-[15px] font-medium text-mute">Entre le code donné par le responsable. Tu gardes tes autres restos : tu passes de l&apos;un à l&apos;autre dans Réglages.</p>
      <JoinResto initialCode={code} />
    </>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <Join />
    </Suspense>
  );
}
