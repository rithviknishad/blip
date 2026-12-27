import { OpenPlanCard } from "@/ai/replan/ReplanCard";
import { cardSlotAtom } from "@/atoms/hud";
import { pickingAtom } from "@/atoms/map";
import { AreaPill } from "@/components/Area/AreaPill";
import { ChapterMoments } from "@/components/Chapter/ChapterMoments";
import { Board } from "@/components/Desktop/Board";
import { DayTimeline } from "@/components/Desktop/DayTimeline";
import { Shortcuts } from "@/components/Desktop/Shortcuts";
import { Brief } from "@/components/Director/Brief";
import { CommandBar } from "@/components/Director/CommandBar";
import { CompleteBanner } from "@/components/Hud/CompleteBanner";
import { Legend } from "@/components/Hud/Legend";
import { ListButton } from "@/components/Hud/ListButton";
import { ObjectiveTag } from "@/components/Hud/ObjectiveTag";
import { useReach } from "@/components/Hud/useReach";
import { WorldLayer } from "@/components/Hud/WorldLayer";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { MapControls } from "@/map/nav/MapControls";
import { Conversation } from "@/voice/conversation/Conversation";
import { Outlet, useMatches } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";

/** The map alone, and the card of one mission. */
const OVER_THE_MAP: string[] = ["/_app/", "/_app/missions/$missionId/"];

/**
 * The HUD, on every signed-in screen, with that screen over it. This file
 * decides where the parts are: `top`, `bottom` and `objective` are only here. A
 * part draws itself, or nothing. Frozen: a packet fills in its part and leaves
 * this alone. Packet 1I puts them together.
 */
export function AppLayout() {
  const { t } = useTranslation("director");
  const docked = useIsDocked();
  const picking = useAtomValue(pickingAtom);
  const setCardSlot = useSetAtom(cardSlotAtom);
  // Every other screen is a sheet: over the bar on a phone, beside the map else.
  // By route, not by address: "new" would pass for the ID of a mission.
  const inSheet = !useMatches({
    select: (matches) => OVER_THE_MAP.includes(matches.at(-1)?.routeId ?? ""),
  });
  const top = useReach("top");
  const bottom = useReach("bottom");
  const covered = picking || (inSheet && !docked);
  return (
    <>
      <WorldLayer />
      {docked && <Board />}
      {/* While a spot is picked, the hint for it stands here. */}
      <header
        ref={top}
        hidden={picking}
        className={cn(
          // On a small screen the day has no room beside the objective.
          "top max-xl:[&>.today]:hidden",
          // A docked sheet is wider than the board.
          inSheet && "lg:left-106",
        )}
      >
        {/* Never as far as the card on the right. */}
        <div className="objective glass max-w-full lg:max-w-[calc(100%-256px)]">
          <ObjectiveTag />
          {/* A sheet of a phone would cut it in half. */}
          <div hidden={inSheet && !docked}>
            <Brief />
          </div>
        </div>
        {docked ? <DayTimeline /> : <ListButton />}
      </header>
      <MapControls />
      {/* Stands on the on-screen keyboard. */}
      <div
        ref={bottom}
        className={cn(
          "group/bottom bottom mb-(--keyboard)",
          inSheet && "lg:left-106",
        )}
      >
        {/* A card makes room while the user types. */}
        {!docked && (
          <div
            ref={setCardSlot}
            className="group-has-[input:focus]/bottom:hidden empty:hidden"
          />
        )}
        {/* Hidden, not removed: words that were typed stay. */}
        <section
          aria-label={t("bar_label")}
          hidden={covered}
          className="contents"
        >
          <AreaPill />
          {!docked && <Legend />}
          <CommandBar inSheet={inSheet} />
        </section>
        {!covered && <Conversation />}
      </div>
      <Outlet />
      <OpenPlanCard />
      <CompleteBanner />
      <ChapterMoments />
      {docked && <Shortcuts />}
    </>
  );
}
