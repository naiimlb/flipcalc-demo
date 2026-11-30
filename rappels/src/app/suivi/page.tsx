"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Header } from "@/components/Header";
import { ManagerOnly } from "@/components/RoleGate";
import { ServiceFollow, useFollowDate } from "@/components/ServiceFollow";
import { Skeleton } from "@/components/Skeleton";
import { useNowMs } from "@/lib/store";

function Follow() {
  const asked = useSearchParams().get("j");
  const nowMs = useNowMs();
  const d = useFollowDate(asked, nowMs);
  if (!d) return <Skeleton />;
  const nav = "flex size-12 items-center justify-center rounded-full bg-white text-xl font-extrabold shadow-card";
  return (
    <>
      <Header title="Suivi du service" />
      <div className="mb-4 flex items-center justify-between gap-2">
        <Link href={`/suivi?j=${d.prev}`} aria-label="Jour précédent" className={nav}>‹</Link>
        <p className="text-center text-[15px] font-extrabold first-letter:uppercase">{d.label}</p>
        <Link href={`/suivi?j=${d.next}`} aria-label="Jour suivant" className={nav}>›</Link>
      </div>
      <ServiceFollow date={d.date} />
    </>
  );
}

export default function SuiviPage() {
  return (
    <ManagerOnly>
      <Suspense fallback={<Skeleton />}>
        <Follow />
      </Suspense>
    </ManagerOnly>
  );
}
