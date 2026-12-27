import { planAtom } from "@/ai/replan/confirmPlan";
import { confirmAtom } from "@/atoms/confirm";
import { completedTitleAtom, GAP, reachAtom, showOnMapAtom } from "@/atoms/hud";
import { pickingAtom } from "@/atoms/map";
import { ChapterSummary } from "@/components/Chapter/ChapterSummary";
import {
  chapterNumber,
  mapIsTakenAtom,
  nextMoment,
  reopened,
  toldAtom,
} from "@/components/Chapter/moments";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { daysText } from "@/lib/format";
import { isTalkingAtom } from "@/voice/conversation/voiceAtom";
import type { World, WorldChapter } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useMatch, useNavigate, useRouterState } from "@tanstack/react-router";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

/** How long the title stays, if nobody taps. */
export const OPENING_MS = 3200;

/** Somebody else has the word: a question, a plan, the voice, the banner. */
const isBusyAtom = atom(
  (get) =>
    get(confirmAtom) !== null ||
    get(planAtom) !== null ||
    get(pickingAtom) ||
    get(isTalkingAtom) ||
    get(completedTitleAtom) !== null,
);

/** What I am typing must not go under a title. */
const IN_A_FORM = /\/(new|edit)$/;

const onVisibility = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
/** A chapter begins at midnight. Its title waits for somebody who looks. */
const useIsSeen = () =>
  useSyncExternalStore(
    onVisibility,
    () => document.visibilityState === "visible",
  );

/** Both ends of a chapter. Draws nothing the rest of the time. */
export function ChapterMoments() {
  const world = useWorld();
  const [told, setTold] = useAtom(toldAtom);
  const isBusy = useAtomValue(isBusyAtom);
  const inForm = useRouterState({
    select: ({ location }) => IN_A_FORM.test(location.pathname),
  });
  const isSeen = useIsSeen();
  const showOnMap = useSetAtom(showOnMapAtom);
  const takeMap = useSetAtom(mapIsTakenAtom);

  const again = world.ready ? reopened(world.chapters, told).join() : "";
  const forget = useEffectEvent((ids: string[]) =>
    setTold((old) => ({
      ...old,
      finished: old.finished.filter((id) => !ids.includes(id)),
    })),
  );
  useEffect(() => {
    if (again) forget(again.split(","));
  }, [again]);

  const moment =
    world.ready && !isBusy && !inForm && isSeen
      ? nextMoment(world, told)
      : null;

  /** After the title, the map goes where the chapter is. */
  const begin = ({ id }: WorldChapter) => {
    setTold((old) => ({ ...old, opened: [...old.opened, id] }));
    const there = world.missions.filter(
      ({ chapter, place_read }) => chapter === id && place_read,
    );
    if (there.length === 0) return;
    takeMap(true);
    showOnMap(there.map((mission) => mission.id));
  };

  return (
    <>
      {/* Always there: a live region that comes with its text is often not read. */}
      <div aria-live="polite">
        {moment?.type === "opening" && (
          <Opening
            key={moment.chapter.id}
            chapter={moment.chapter}
            number={chapterNumber(world.chapters, moment.chapter)}
            onEnd={() => begin(moment.chapter)}
          />
        )}
      </div>
      <Ending
        chapter={moment?.type === "ending" ? moment.chapter : null}
        world={world}
        onClose={(id) =>
          setTold((old) => ({ ...old, finished: [...old.finished, id] }))
        }
      />
    </>
  );
}

/**
 * The title of a chapter, over the map. It never holds up a tap: a tap goes to what is
 * under it, and ends it (`pointer-events: none` in `hud.css`).
 */
function Opening({
  chapter: { title, starts_on, ends_on },
  number,
  onEnd,
}: {
  chapter: WorldChapter;
  number: number;
  onEnd: () => void;
}) {
  const { t } = useTranslation("chapter");
  const end = useEffectEvent(onEnd);
  useEffect(() => {
    const stop = () => end();
    const timer = window.setTimeout(stop, OPENING_MS);
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("keydown", stop, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("keydown", stop, true);
    };
  }, []);

  return (
    <div className="chapter-title">
      <div>
        <small>{t("opens", { number })}</small>
        <b className={title.length > 32 ? "long" : undefined}>{title}</b>
        <span>
          {ends_on
            ? daysText(starts_on, ends_on)
            : t("days_open", { from: daysText(starts_on, null) })}
        </span>
      </div>
    </div>
  );
}

/** The summary, once, when all that must be done is done or its days are over. */
function Ending({
  chapter,
  world,
  onClose,
}: {
  chapter: WorldChapter | null;
  world: World;
  onClose: (id: string) => void;
}) {
  const { t } = useTranslation("chapter");
  const navigate = useNavigate();
  const { notice } = useAtomValue(reachAtom);
  // The card of the last mission would hold its notice up, in the way of the summary.
  const card = useMatch({
    from: "/_app/missions/$missionId/",
    shouldThrow: false,
  });
  const hasCard = chapter !== null && card !== undefined;
  useEffect(() => {
    if (hasCard) void navigate({ to: "/" });
  }, [hasCard, navigate]);

  if (!chapter || hasCard) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose(chapter.id)}>
      <DialogContent
        className="max-w-sm"
        // The notice keeps its place under it, because it has the way back.
        style={{ top: `calc(50% - ${notice ? (notice + GAP) / 2 : 0}px)` }}
      >
        <div>
          <DialogDescription>{t("complete")}</DialogDescription>
          <DialogTitle className="font-display text-2xl leading-none font-bold tracking-normal wrap-anywhere">
            {chapter.title}
          </DialogTitle>
        </div>
        <ChapterSummary chapter={chapter} world={world} />
      </DialogContent>
    </Dialog>
  );
}
