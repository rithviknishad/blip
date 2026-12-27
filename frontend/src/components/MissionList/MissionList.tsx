import { hiddenKindsAtom } from "@/atoms/hud";
import {
  ProgressBar,
  useProgressText,
} from "@/components/Chapter/ChapterProgress";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { statusLine } from "@/components/MissionCard/statusLine";
import { groupMissions, type GroupKey } from "@/components/MissionList/groups";
import { MissionRow } from "@/components/MissionList/MissionRow";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { queries } from "@/Utils/request/queries";
import type { WorldChapter } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

export interface MissionListProps {
  /** The mission that is open, or null. */
  selectedId: string | null;
}

/** The groups and rows, for the sheet and for the desktop board. Packet 1G. */
export function MissionList({ selectedId }: MissionListProps) {
  const { t } = useTranslation(["mission", "hud"]);
  const world = useWorld();
  const hiddenKinds = useAtomValue(hiddenKindsAtom);
  const queryClient = useQueryClient();
  const retrying = useIsFetching() > 0;

  if (world.failed)
    return (
      <LoadFailed
        text={t("list_failed")}
        retrying={retrying}
        onRetry={() =>
          void Promise.all(
            [
              queries.missions(),
              queries.places(),
              queries.events(),
              queries.me(),
            ].map(({ queryKey }) =>
              queryClient.invalidateQueries({ queryKey }),
            ),
          )
        }
      />
    );
  if (!world.ready) return <LoadingRows />;
  if (world.missions.length === 0)
    return (
      <EmptyState title={t("hud:empty_title")} text={t("hud:empty_body")} />
    );

  const groups = groupMissions(world, hiddenKinds);
  if (groups.length === 0)
    return <EmptyState text={t("list_filtered_empty")} />;

  return groups.map(({ key, missions }) => (
    <section key={key} aria-labelledby={`group-${key}`}>
      <h2 id={`group-${key}`} className="group">
        {key === "group_chapter" && world.focus ? (
          <ChapterLink chapter={world.focus} />
        ) : (
          t(key as Exclude<GroupKey, "group_chapter">)
        )}
      </h2>
      <ul>
        {missions.map((mission) => (
          <li key={mission.id}>
            <MissionRow
              mission={mission}
              line={statusLine(mission, world)}
              selected={mission.id === selectedId}
            />
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** The chapter in focus, over what is left of it. */
function ChapterLink({ chapter }: { chapter: WorldChapter }) {
  const progressText = useProgressText();
  return (
    <Link
      to="/chapters/$chapterId"
      params={{ chapterId: chapter.id }}
      className="-mx-2 grid min-h-11 content-center gap-1.5 rounded-md px-2 py-1.5 focus-ring hover:bg-hud-raised"
    >
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-md text-ink">
          {chapter.title}
        </span>
        <span className="flex-none font-normal">{progressText(chapter)}</span>
        <ChevronRightIcon aria-hidden className="size-4 flex-none" />
      </span>
      <ProgressBar chapter={chapter} />
    </Link>
  );
}

function LoadingRows() {
  return (
    <div aria-busy>
      {[1, 2, 3, 4, 5, 6].map((row) => (
        <div key={row} className="row">
          <Skeleton className="size-8 rounded-md" />
          <span className="g">
            <Skeleton className="h-4.5 w-3/5" />
            <Skeleton className="mt-2 h-3.5 w-2/5" />
          </span>
        </div>
      ))}
    </div>
  );
}
