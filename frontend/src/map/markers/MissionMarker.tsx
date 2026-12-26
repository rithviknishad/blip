import { MissionIcon } from "@/components/Common/MissionIcon";
import { cn } from "@/lib/utils";
import type { WorldMission } from "@/world/types";
import { useState, type AnimationEvent } from "react";

interface MissionMarkerProps {
  mission: WorldMission;
  selected: boolean;
  /** True on the render where the mission first appears. */
  landed: boolean;
  /** True on the render where the mission stops being locked. */
  unlocked: boolean;
  onSelect: (missionId: string) => void;
}

/** One mission on the map. Its words are in the mission list, not here. */
export function MissionMarker({
  mission,
  selected,
  landed,
  unlocked,
  onSelect,
}: MissionMarkerProps) {
  const [drop, setDrop] = useState(landed);
  const [unlock, setUnlock] = useState(unlocked);
  // A new value from the parent starts the animation again, during this render.
  const [seen, setSeen] = useState({ landed, unlocked });
  if (seen.landed !== landed || seen.unlocked !== unlocked) {
    setSeen({ landed, unlocked });
    if (landed) setDrop(true);
    if (unlocked) setUnlock(true);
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
      type="button"
      tabIndex={-1}
      onClick={() => onSelect(mission.id)}
      onAnimationEnd={onAnimationEnd}
      className={cn(
        "mk-wrap",
        selected && "sel",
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
