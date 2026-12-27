import { MissionIcon } from "@/components/Common/MissionIcon";
import { cn } from "@/lib/utils";
import { useState } from "react";

interface SuggestionMarkerProps {
  selected: boolean;
  onSelect: () => void;
}

/**
 * A "?" on the map: something nice that Blip noticed. A little smaller than a
 * mission, because it is only an offer. It lands once, when it comes.
 */
export function SuggestionMarker({
  selected,
  onSelect,
}: SuggestionMarkerProps) {
  const [drop, setDrop] = useState(true);
  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={onSelect}
      // The drop plays on the pin, and its ping on the button after it.
      onAnimationEnd={({ animationName }) => {
        if (animationName !== "drop") setDrop(false);
      }}
      className={cn("mk-wrap", selected && "sel", drop && "drop")}
    >
      <span className="mk-pin">
        <MissionIcon kind="suggestion" className="size-14 scale-85" />
      </span>
    </button>
  );
}
