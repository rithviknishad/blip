import { cardSlotAtom } from "@/atoms/hud";
import { pickingAtom } from "@/atoms/map";
import { Board } from "@/components/Desktop/Board";
import { DayTimeline } from "@/components/Desktop/DayTimeline";
import { Shortcuts } from "@/components/Desktop/Shortcuts";
import { Brief } from "@/components/Director/Brief";
import { CommandBar } from "@/components/Director/CommandBar";
import { CompleteBanner } from "@/components/Hud/CompleteBanner";
import { Legend } from "@/components/Hud/Legend";
import { ListButton } from "@/components/Hud/ListButton";
import { ObjectiveTag } from "@/components/Hud/ObjectiveTag";
import { WorldLayer } from "@/components/Hud/WorldLayer";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { MapControls } from "@/map/nav/MapControls";
import { Outlet, useMatchRoute } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";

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
  const matches = useMatchRoute();
  // Every other screen is a sheet: over the bar on a phone, beside the map else.
  const inSheet =
    !matches({ to: "/" }) && !matches({ to: "/missions/$missionId" });
  const covered = picking || (inSheet && !docked);
  return (
    <>
      <WorldLayer />
      {docked && <Board />}
      <header className="top">
        <div className="objective">
          <ObjectiveTag />
          <Brief />
        </div>
        {docked ? <DayTimeline /> : <ListButton />}
      </header>
      <MapControls />
      {/* Stands on the on-screen keyboard. */}
      <div className="group/bottom bottom mb-(--keyboard)">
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
          {!docked && <Legend />}
          <CommandBar inSheet={inSheet} />
        </section>
      </div>
      <Outlet />
      <CompleteBanner />
      {docked && <Shortcuts />}
    </>
  );
}
