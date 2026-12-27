import { flatMapAtom, floorAtom, GAP, reachAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { positionAtom, positionStateAtom } from "@/atoms/position";
import { startFlatAtom } from "@/atoms/settings";
import { useIsDocked } from "@/hooks/useMediaQuery";
import type { DevicePosition } from "@/lib/geolocation";
import { frameMap, MAP_PITCH, mapAtom } from "@/map/mapAtom";
import { startWatching } from "@/map/nav/watchPosition";
import { useAtom, useAtomValue, useStore } from "jotai";
import { LocateFixedIcon } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** Above this many metres, the position is too rough to fly to quietly. */
const WEAK_ACCURACY = 100;

/** The setting is read once for the whole life of the page, not per mount. */
let settingTaken = false;

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The two buttons with their gap, and the list button above them. Pixels. */
const ROOM = 190;

/**
 * The 2D and "Go to me" buttons on the right edge. Notices come only after a
 * tap on "Go to me", never from the watch alone.
 */
export function MapControls() {
  const { t } = useTranslation(["map", "place"]);
  const store = useStore();
  const map = useAtomValue(mapAtom);
  const picking = useAtomValue(pickingAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const docked = useIsDocked();
  const { notice } = useAtomValue(reachAtom);
  const floor = useAtomValue(floorAtom);
  const position = useAtomValue(positionAtom);
  const positionState = useAtomValue(positionStateAtom);
  const [flat, setFlat] = useAtom(flatMapAtom);
  const startFlat = useAtomValue(startFlatAtom);
  /** A tap on "Go to me" that has not found a position yet. */
  const waiting = useRef(false);

  useEffect(() => {
    if (settingTaken) return;
    settingTaken = true;
    setFlat(startFlat);
  }, [startFlat, setFlat]);

  // Flat when the map arrives, with no flight, if the map is flat now.
  useEffect(() => {
    if (map && store.get(flatMapAtom)) map.setPitch(0);
  }, [map, store]);

  const fly = useCallback(
    (found: DevicePosition) => {
      if (!map) return;
      frameMap(map, insets, found);
      if (found.accuracy > WEAK_ACCURACY)
        toast(t("map:gps_weak", { metres: Math.round(found.accuracy) }));
    },
    [map, insets, t],
  );

  // The first fix after a tap, once there is a map to fly on. A notice comes
  // only when the state turns into a refusal during that tap.
  useEffect(() => {
    if (!waiting.current) return;
    if (positionState === "found") {
      if (!position || !map) return;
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

  // On a phone a card and a notice push them up, so that they stand right above.
  const isPushed = !docked && (insets.bottom > 0 || notice > 0);
  // No room between the list button and a high panel.
  if (picking || (isPushed && window.innerHeight - floor < ROOM)) return null;

  const toggleFlat = () => {
    const next = !flat;
    setFlat(next);
    map?.easeTo({
      pitch: next ? 0 : MAP_PITCH,
      duration: prefersStill() ? 0 : 700,
    });
  };

  const goToMe = () => {
    // A refusal is said at once, and the watch is asked again. A position from
    // before a refusal is not flown to.
    if (positionState === "denied") {
      toast(t("map:gps_denied"));
      startWatching();
      return;
    }
    if (positionState === "unavailable" && !position) {
      toast(t("place:gps_unavailable"));
      startWatching();
      return;
    }
    if (position && map) {
      fly(position);
      return;
    }
    // Without a map yet, the tap waits for it, as it waits for a position.
    waiting.current = true;
    startWatching();
  };

  return (
    <div
      className="side glass fade"
      style={isPushed ? { bottom: floor + GAP } : undefined}
    >
      <button
        type="button"
        className="ib focus-ring"
        data-key="m"
        aria-label={t(flat ? "map:switch_3d" : "map:switch_2d")}
        onClick={toggleFlat}
      >
        <span className="lbl">{t(flat ? "map:short_3d" : "map:short_2d")}</span>
      </button>
      <button
        type="button"
        className="ib focus-ring"
        data-key="l"
        aria-label={t("map:go_to_me")}
        onClick={goToMe}
      >
        <LocateFixedIcon aria-hidden />
      </button>
    </div>
  );
}
