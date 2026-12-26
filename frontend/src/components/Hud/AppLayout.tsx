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
import { Outlet } from "@tanstack/react-router";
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
      <section aria-label={t("bar_label")} className="bottom mb-(--keyboard)">
        {!docked && <Legend />}
        <CommandBar />
      </section>
      <Outlet />
      <CompleteBanner />
      {docked && <Shortcuts />}
    </>
  );
}
