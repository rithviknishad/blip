import { LoadFailed } from "@/components/Common/LoadFailed";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { MissionRead } from "@/types/mission/mission";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Finds one mission in the mission list, and covers every way that can fail. */
export function WithMission({
  missionId,
  onBack,
  children,
}: {
  missionId: string;
  onBack: () => void;
  children: (mission: MissionRead) => ReactNode;
}) {
  const { t } = useTranslation("mission");
  const { data, error, refetch, isFetching } = useQuery(queries.missions());
  const mission = data?.find(({ id }) => id === missionId);
  if (mission) return children(mission);

  return (
    <>
      <SheetHeader title={t("list_title")} onBack={onBack} />
      <SheetBody>
        {data && !isFetching ? (
          <EmptyState title={t("missing.title")} text={t("missing.text")}>
            <Link to="/missions" className={buttonVariants()}>
              {t("missing.action")}
            </Link>
          </EmptyState>
        ) : error ? (
          <LoadFailed
            text={t("list_failed")}
            retrying={isFetching}
            onRetry={() => void refetch()}
          />
        ) : (
          <div aria-busy className="grid gap-3">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-13" />
            <Skeleton className="h-13" />
          </div>
        )}
      </SheetBody>
    </>
  );
}
