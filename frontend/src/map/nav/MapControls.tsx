import { flatMapAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { positionAtom, positionStateAtom } from "@/atoms/position";
import { startFlatAtom } from "@/atoms/settings";
import type { DevicePosition } from "@/lib/geolocation";
import { MAP_PITCH, frameMap, mapAtom } from "@/map/mapAtom";
import { startWatching } from "@/map/nav/watchPosition";
import { useAtom, useAtomValue } from "jotai";
import { LocateFixedIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** Above this many metres, the position is too rough to fly to quietly. */
const WEAK_ACCURACY = 100;

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The 2D and "Go to me" buttons on the right edge. Notices come only after a
 * tap on "Go to me", never from the watch alone.
 */
export function MapControls() {
  const { t } = useTranslation(["map", "place"]);
  const map = useAtomValue(mapAtom);
  const picking = useAtomValue(pickingAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const position = useAtomValue(positionAtom);
  const positionState = useAtomValue(positionStateAtom);
  const [flat, setFlat] = useAtom(flatMapAtom);
  const startFlat = useAtomValue(startFlatAtom);
  // Read once, on mount, so a later change in settings does not move the map.
  const [openFlat] = useState(startFlat);
  /** A tap on "Go to me" that has not found a position yet. */
  const waiting = useRef(false);

  useEffect(() => {
    setFlat(openFlat);
  }, [openFlat, setFlat]);

  // A flat start has no flight: the map is set flat as soon as it exists.
  useEffect(() => {
    if (map && openFlat) map.setPitch(0);
  }, [map, openFlat]);

  const fly = useCallback(
    (found: DevicePosition) => {
      if (!map) return;
      frameMap(map, insets, found);
      if (found.accuracy > WEAK_ACCURACY)
        toast(t("map:gps_weak", { metres: Math.round(found.accuracy) }));
    },
    [map, insets, t],
  );

  // The first position after a tap, once the map is there to fly.
  useEffect(() => {
    if (!waiting.current) return;
    if (position) {
      if (!map) return;
      waiting.current = false;
      fly(position);
    } else if (positionState === "denied") {
      waiting.current = false;
      toast(t("map:gps_denied"));
    } else if (positionState === "unavailable") {
      waiting.current = false;
      toast(t("place:gps_unavailable"));
    }
  }, [map, position, positionState, fly, t]);

  if (picking) return null;

  const toggleFlat = () => {
    const next = !flat;
    setFlat(next);
    map?.easeTo({
      pitch: next ? 0 : MAP_PITCH,
      duration: prefersStill() ? 0 : 700,
    });
  };

  // A tap before the map is on screen waits for it, like one that waits for
  // a position.
  const goToMe = () => {
    if (position && map) {
      fly(position);
      return;
    }
    waiting.current = true;
    startWatching();
  };

  return (
    <div className="side fade">
      <button
        type="button"
        className="ib glass focus-ring"
        data-key="m"
        aria-label={t(flat ? "map:switch_3d" : "map:switch_2d")}
        onClick={toggleFlat}
      >
        <span className="lbl">{t(flat ? "map:short_3d" : "map:short_2d")}</span>
      </button>
      <button
        type="button"
        className="ib glass focus-ring"
        data-key="l"
        aria-label={t("map:go_to_me")}
        onClick={goToMe}
      >
        <LocateFixedIcon aria-hidden />
      </button>
    </div>
  );
}
