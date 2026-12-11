"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ManagerOnly } from "@/components/RoleGate";
import { ServiceFollow, useFollowDate } from "@/components/ServiceFollow";
import { Skeleton } from "@/components/Skeleton";
import { ButtonLink, IconLink, PageHeader } from "@/components/ui";
import { dateKey, serviceDate } from "@/lib/service";
import { useNowMs } from "@/lib/store";

function Follow() {
  const asked = useSearchParams().get("j");
  const nowMs = useNowMs();
  const d = useFollowDate(asked, nowMs);
  if (!d) return <Skeleton />;
  const today = dateKey(serviceDate(new Date(nowMs!)));
  return (
    <>
      <PageHeader
        title="Suivi du service"
        subtitle={d.label.charAt(0).toUpperCase() + d.label.slice(1)}
        actions={
          <>
            {d.date !== today && <ButtonLink href="/suivi" variant="secondary">Aujourd&apos;hui</ButtonLink>}
            <IconLink href={`/suivi?j=${d.prev}`} label="Jour précédent" icon={ChevronLeft} />
            <IconLink href={`/suivi?j=${d.next}`} label="Jour suivant" icon={ChevronRight} />
          </>
        }
      />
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
