import { LoadFailed } from "@/components/Common/LoadFailed";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { PlaceRead } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Finds one place in the place book, and covers every way that can fail. */
export function WithPlace({
  placeId,
  onBack,
  children,
}: {
  placeId: string;
  onBack: () => void;
  children: (place: PlaceRead) => ReactNode;
}) {
  const { t } = useTranslation("place");
  const { data, error, refetch, isFetching } = useQuery(queries.places());
  const place = data?.find(({ id }) => id === placeId);
  if (place) return children(place);

  return (
    <>
      <SheetHeader title={t("list_title")} onBack={onBack} />
      <SheetBody>
        {data && !isFetching ? (
          <EmptyState title={t("missing.title")} text={t("missing.text")}>
            <Link to="/places" className={buttonVariants()}>
              {t("missing.action")}
            </Link>
          </EmptyState>
        ) : error ? (
          <LoadFailed
            text={t("load_failed")}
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
