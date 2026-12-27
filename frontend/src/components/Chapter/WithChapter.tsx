import { LoadFailed } from "@/components/Common/LoadFailed";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { queries } from "@/Utils/request/queries";
import type { World, WorldChapter } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Finds one chapter, and covers every way that can fail. */
export function WithChapter({
  chapterId,
  onBack,
  children,
}: {
  chapterId: string;
  onBack: () => void;
  children: (chapter: WorldChapter, world: World) => ReactNode;
}) {
  const { t } = useTranslation("chapter");
  const world = useWorld();
  const { data, error, refetch, isFetching } = useQuery(queries.chapters());
  const chapter = world.chapters.find(({ id }) => id === chapterId);
  if (chapter && world.ready) return children(chapter, world);

  const failed = error ?? world.failed;
  return (
    <>
      <SheetHeader title={t("list_title")} onBack={onBack} />
      <SheetBody>
        {data && world.ready && !isFetching ? (
          <EmptyState title={t("missing.title")} text={t("missing.text")}>
            <Link to="/chapters" className={buttonVariants()}>
              {t("missing.action")}
            </Link>
          </EmptyState>
        ) : failed ? (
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
