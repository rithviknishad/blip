import { MissionIcon } from "@/components/Common/MissionIcon";
import { cn } from "@/lib/utils";
import type { WorldMission } from "@/world/types";
import { useState, type AnimationEvent } from "react";

interface MissionMarkerProps {
  mission: WorldMission;
  selected: boolean;
  /** It steps back for the chapter in focus. */
  back?: boolean;
  /** How many times the mission has landed on the map so far. */
  landed: number;
  /** How many times the mission has stopped being locked so far. */
  unlocked: number;
  onSelect: (missionId: string) => void;
}

/** One mission on the map. Its words are in the mission list, not here. */
export function MissionMarker({
  mission,
  selected,
  back = false,
  landed,
  unlocked,
  onSelect,
}: MissionMarkerProps) {
  const [seen, setSeen] = useState({ landed, unlocked });
  const [drop, setDrop] = useState(landed > 0);
  const [unlock, setUnlock] = useState(unlocked > 0);
  // Each time a count goes up, the button is made again, so that the
  // animation plays even when its class is still there.
  const [run, setRun] = useState(0);
  if (seen.landed !== landed || seen.unlocked !== unlocked) {
    const up = landed > seen.landed || unlocked > seen.unlocked;
    setSeen({ landed, unlocked });
    if (landed > seen.landed) setDrop(true);
    if (unlocked > seen.unlocked) setUnlock(true);
    if (up) setRun((n) => n + 1);
  }

  // The drop plays on the pin, and its ping on the button after it. The
  // unlock plays on the pin only. The two never run together, so whichever
  // ends first clears both only when it is not the drop itself.
  const onAnimationEnd = (event: AnimationEvent<HTMLButtonElement>) => {
    if (event.animationName === "drop") return;
    setDrop(false);
    setUnlock(false);
  };

  return (
    <button
      key={run}
      type="button"
      tabIndex={-1}
      onClick={() => onSelect(mission.id)}
      onAnimationEnd={onAnimationEnd}
      className={cn(
        "mk-wrap",
        selected ? "sel" : back && "back",
        drop && "drop",
        unlock && "unlock",
      )}
    >
      <span className="mk-pin">
        <MissionIcon
          kind={mission.kind}
          status={mission.derived.status}
          title={mission.title}
          className="size-14"
        />
      </span>
    </button>
  );
}
