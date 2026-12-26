import { Board } from "@/components/Desktop/Board";
import { DayTimeline } from "@/components/Desktop/DayTimeline";
import { Shortcuts } from "@/components/Desktop/Shortcuts";
import { Brief } from "@/components/Director/Brief";
import { CommandBar } from "@/components/Director/CommandBar";
import { CompleteBanner } from "@/components/Hud/CompleteBanner";
import { Legend } from "@/components/Hud/Legend";
import { ObjectiveTag } from "@/components/Hud/ObjectiveTag";
import { WorldLayer } from "@/components/Hud/WorldLayer";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { MapControls } from "@/map/nav/MapControls";
import { Outlet } from "@tanstack/react-router";

/**
 * The HUD, on every signed-in screen, with that screen over it. Each part
 * places itself with its class from `hud.css`. Frozen: a packet fills in its
 * part and leaves this file alone. Packet 1I puts the parts in here.
 */
export function AppLayout() {
  const docked = useIsDocked();
  return (
    <>
      <WorldLayer />
      {docked && <Board />}
      <ObjectiveTag />
      {docked && <DayTimeline />}
      <Brief />
      <MapControls />
      {!docked && <Legend />}
      <CommandBar />
      <Outlet />
      <CompleteBanner />
      {docked && <Shortcuts />}
    </>
  );
}
