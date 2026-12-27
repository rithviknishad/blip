import { showOnMapAtom } from "@/atoms/hud";
import { mapInsetsAtom } from "@/atoms/map";
import {
  ProgressBar,
  useProgressText,
} from "@/components/Chapter/ChapterProgress";
import { ChapterSummary } from "@/components/Chapter/ChapterSummary";
import { itineraryOf, startTime } from "@/components/Chapter/itinerary";
import { useChapterActions } from "@/components/Chapter/useChapterActions";
import { WithChapter } from "@/components/Chapter/WithChapter";
import { Checklist } from "@/components/Checklist/Checklist";
import { ItemInput } from "@/components/Checklist/ItemInput";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { statusLine } from "@/components/MissionCard/statusLine";
import { MissionRow } from "@/components/MissionList/MissionRow";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  HudSheet,
  SheetBody,
  SheetFooter,
  SheetHeader,
} from "@/components/ui/hud-sheet";
import { Switch } from "@/components/ui/switch";
import { shownItems } from "@/engine/checklist";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { timeText } from "@/lib/dates";
import { dayText, daysText } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { World, WorldChapter } from "@/world/types";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/** One chapter: its days, what is left, what to bring, and its missions day by day. */
export function ChapterSheet() {
  const { t } = useTranslation("chapter");
  const { chapterId } = useParams({ from: "/_app/chapters/$chapterId/" });
  const navigate = useNavigate();
  const toList = () => void navigate({ to: "/chapters" });
  return (
    <main>
      <HudSheet
        label={t("label")}
        onClose={() => void navigate({ to: "/" })}
        tall
      >
        <WithChapter chapterId={chapterId} onBack={toList}>
          {(chapter, world) => (
            <Detail
              key={chapter.id}
              chapter={chapter}
              world={world}
              onBack={toList}
            />
          )}
        </WithChapter>
      </HudSheet>
    </main>
  );
}

function Detail({
  chapter,
  world,
  onBack,
}: {
  chapter: WorldChapter;
  world: World;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation("chapter");
  const navigate = useNavigate();
  const docked = useIsDocked();
  const actions = useChapterActions(chapter);
  const progressText = useProgressText();
  const showOnMap = useSetAtom(showOnMapAtom);
  const { id, starts_on, ends_on, derived } = chapter;

  const days = itineraryOf(chapter, world.missions);
  const missions = days.flatMap(({ missions }) => missions);
  const isOver = derived.status === "finished";
  const frame = () =>
    showOnMap(
      missions
        .filter(({ place_read }) => place_read)
        .map((mission) => mission.id),
    );
  useFrameOnce(docked ? frame : null);

  const focus = async () => {
    if (!(await actions.focus())) return;
    // The sheet of a phone hides the map, and the map is what changes.
    if (!docked) void navigate({ to: "/" });
    frame();
  };

  return (
    <>
      <SheetHeader title={chapter.title} onBack={onBack} />
      <SheetBody>
        <ConnectionNote />
        <p className="text-ink-soft">
          {[
            ends_on
              ? daysText(starts_on, ends_on)
              : t("days_open", { from: daysText(starts_on, null) }),
            derived.in_focus ? t("in_focus") : null,
            isOver ? null : progressText(chapter),
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
        {isOver ? (
          <div className="pt-3">
            <ChapterSummary chapter={chapter} world={world} />
          </div>
        ) : (
          <ProgressBar chapter={chapter} className="mt-2.5" />
        )}
        {derived.status === "running" && !derived.in_focus && (
          <div className="pt-3">
            <Button disabled={actions.busy} onClick={() => void focus()}>
              {t("focus")}
            </Button>
          </div>
        )}

        {/* Nobody packs for what is over. */}
        {!isOver && (
          <Checklist
            owner={{ chapter_id: id }}
            items={shownItems(chapter, null, world.local_now.slice(0, 10))}
          >
            <div className="pt-1">
              <ItemInput onAdd={actions.add} />
            </div>
          </Checklist>
        )}

        <section aria-labelledby={`missions-${id}`} className="pt-2">
          <h2 id={`missions-${id}`} className="group">
            {t("missions")}
          </h2>
          {days.map(({ date, missions: on }) => (
            <div key={date} className="pt-1.5">
              <h3 className="text-sm font-medium first-letter:uppercase">
                {dayText(date, world.local_now)}
              </h3>
              <ul>
                {on.map((mission) => {
                  const time = startTime(mission);
                  return (
                    <li key={mission.id}>
                      <MissionRow
                        mission={mission}
                        line={statusLine(mission, world)}
                        planned={{
                          time: time && timeText(time, i18n.language),
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {!isOver && (
            <Link
              to="/missions/new"
              search={{ chapter: id }}
              className={cn(
                buttonVariants({ variant: "quiet" }),
                "mt-2 w-full focus-ring",
              )}
            >
              {t("add_mission")}
            </Link>
          )}
        </section>
      </SheetBody>
      <SheetFooter>
        <Link
          to="/chapters/$chapterId/edit"
          params={{ chapterId: id }}
          className={cn(buttonVariants({ variant: "primary" }), "focus-ring")}
        >
          {t("edit")}
        </Link>
        {derived.status === "running" && (
          <Button disabled={actions.busy} onClick={() => void actions.end()}>
            {t("end")}
          </Button>
        )}
        {isOver && chapter.ended_at !== null && (
          <Button disabled={actions.busy} onClick={() => void actions.reopen()}>
            {t("reopen")}
          </Button>
        )}
        <DeleteButton
          chapter={chapter}
          count={missions.length}
          busy={actions.busy}
          onDelete={async (withMissions) => {
            if (await actions.remove(withMissions)) onBack();
          }}
        />
      </SheetFooter>
    </>
  );
}

/** Moves the map once, when the sheet has said how much of it is covered. */
function useFrameOnce(frame: (() => void) | null) {
  const { left } = useAtomValue(mapInsetsAtom);
  const framed = useRef(false);
  const run = useEffectEvent(() => frame?.());
  const isOn = frame !== null && left > 0;
  useEffect(() => {
    if (!isOn || framed.current) return;
    framed.current = true;
    run();
  }, [isOn]);
}

/** Asks, and offers to take the missions along. They stay unless I say so. */
function DeleteButton({
  chapter: { title },
  count,
  busy,
  onDelete,
}: {
  chapter: WorldChapter;
  count: number;
  busy: boolean;
  onDelete: (withMissions: boolean) => Promise<void>;
}) {
  const { t } = useTranslation("chapter");
  const [asking, setAsking] = useState(false);
  const [withMissions, setWithMissions] = useState(false);
  const label = useId();
  return (
    <>
      <Button
        variant="danger"
        disabled={busy}
        onClick={() => {
          setWithMissions(false);
          setAsking(true);
        }}
      >
        {t("delete")}
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("delete_ask", { title })}</AlertDialogTitle>
          {count > 0 && (
            <>
              <AlertDialogDescription>
                {t(withMissions ? "delete_body_all" : "delete_body")}
              </AlertDialogDescription>
              <div className="mt-2 flex min-h-12 items-center justify-between gap-4 border-t border-hud-line pt-2">
                <span id={label}>{t("delete_with", { count })}</span>
                <Switch
                  aria-labelledby={label}
                  checked={withMissions}
                  onCheckedChange={setWithMissions}
                />
              </div>
            </>
          )}
          <AlertDialogFooter>
            <Button
              variant="danger"
              onClick={() => {
                setAsking(false);
                void onDelete(withMissions);
              }}
            >
              {t("delete_yes")}
            </Button>
            <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
