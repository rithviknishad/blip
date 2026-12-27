import {
  ProgressBar,
  useProgressText,
} from "@/components/Chapter/ChapterProgress";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  HudSheet,
  SheetBody,
  SheetFooter,
  SheetHeader,
} from "@/components/ui/hud-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChapterStatus } from "@/engine/types";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { daysText } from "@/lib/format";
import { cn } from "@/lib/utils";
import { queries } from "@/Utils/request/queries";
import type { WorldChapter } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

const GROUPS: readonly ChapterStatus[] = ["running", "coming", "finished"];

/** Focus first, then what comes next. Of those that are over, the last one first. */
function inOrder(chapters: readonly WorldChapter[], status: ChapterStatus) {
  const byStart = chapters
    .filter(({ derived }) => derived.status === status)
    .toSorted((a, b) => a.starts_on.localeCompare(b.starts_on));
  if (status === "finished") return byStart.reverse();
  return byStart.toSorted(
    (a, b) => Number(b.derived.in_focus) - Number(a.derived.in_focus),
  );
}

/** Every chapter, in a sheet. */
export function ChapterList() {
  const { t } = useTranslation("chapter");
  const world = useWorld();
  const navigate = useNavigate();
  const docked = useIsDocked();
  const { data, error, refetch, isFetching } = useQuery(queries.chapters());
  const close = () => void navigate({ to: "/" });
  const known = data && world.ready;

  return (
    <main>
      <HudSheet label={t("list_title")} onClose={close} tall>
        <SheetHeader
          title={t("list_title")}
          // A wide screen has the missions under the sheet.
          onBack={docked ? undefined : () => void navigate({ to: "/missions" })}
        />
        <SheetBody>
          <ConnectionNote />
          {!known &&
            (error || world.failed ? (
              <LoadFailed
                text={t("list_failed")}
                retrying={isFetching}
                onRetry={() => void refetch()}
              />
            ) : (
              <div aria-busy className="grid gap-3 pt-3">
                <Skeleton className="h-13" />
                <Skeleton className="h-13" />
              </div>
            ))}
          {known && world.chapters.length === 0 && (
            <EmptyState title={t("empty_title")} text={t("empty_text")} />
          )}
          {known &&
            GROUPS.map((status) => {
              const chapters = inOrder(world.chapters, status);
              if (chapters.length === 0) return null;
              return (
                <section key={status} aria-labelledby={`chapters-${status}`}>
                  <h2 id={`chapters-${status}`} className="group">
                    {t(`group_${status}`)}
                  </h2>
                  <ul>
                    {chapters.map((chapter) => (
                      <li key={chapter.id}>
                        <ChapterRow chapter={chapter} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
        </SheetBody>
        <SheetFooter>
          <Link
            to="/chapters/new"
            className={cn(buttonVariants({ variant: "primary" }), "focus-ring")}
          >
            {t("new")}
          </Link>
        </SheetFooter>
      </HudSheet>
    </main>
  );
}

function ChapterRow({ chapter }: { chapter: WorldChapter }) {
  const { t } = useTranslation("chapter");
  const progressText = useProgressText();
  const { id, title, starts_on, ends_on, derived } = chapter;
  return (
    <Link
      to="/chapters/$chapterId"
      params={{ chapterId: id }}
      className="row focus-ring active:bg-hud-press"
    >
      <span className="g">
        <span className="n">{title}</span>
        <span className="s">
          {[
            ends_on
              ? daysText(starts_on, ends_on)
              : t("days_open", { from: daysText(starts_on, null) }),
            derived.in_focus ? t("in_focus") : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </span>
      <span className="grid w-24 flex-none justify-items-end gap-1.5">
        <span className="d">{progressText(chapter)}</span>
        {derived.status !== "finished" && (
          <ProgressBar chapter={chapter} className="w-full" />
        )}
      </span>
    </Link>
  );
}
