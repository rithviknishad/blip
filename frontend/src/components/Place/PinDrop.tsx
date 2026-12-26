import { BlipMark } from "@/components/Common/BlipMark";
import { Pin } from "@/components/Place/Pin";
import { Button } from "@/components/ui/button";
import { useDevicePosition } from "@/hooks/useDevicePosition";
import { roundCoordinates } from "@/lib/geolocation";
import { frameMap, mapAtom } from "@/map/mapAtom";
import type { Coordinates, PlaceCategory } from "@/types/place/place";
import { useAtomValue } from "jotai";
import { XIcon } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

/** Close enough to tell two buildings apart. */
const PICK_ZOOM = 16;
/** A position less exact than this needs a word of warning. Metres. */
const WEAK_ACCURACY = 100;

/** Where the middle of the pin's foot is on the map, in pixels. */
function footOn(map: MapLibreMap, foot: HTMLElement) {
  const pin = foot.getBoundingClientRect();
  const stage = map.getContainer().getBoundingClientRect();
  return {
    x: pin.left + pin.width / 2 - stage.left,
    y: pin.top + pin.height / 2 - stage.top,
    height: stage.height,
  };
}

/**
 * Picks a spot by moving the map under a fixed pin. Panels must be out of the
 * way: set `pickingAtom` while this is on screen.
 */
export function PinDrop({
  start,
  category,
  onUse,
  onCancel,
}: {
  /** Where to begin. Without it, the map stays where it is. */
  start: Coordinates | null;
  category: PlaceCategory;
  onUse: (position: Coordinates) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation(["place", "map", "common"]);
  const map = useAtomValue(mapAtom);
  const foot = useRef<HTMLSpanElement>(null);
  const [accuracy, setAccuracy] = useState(0);
  /** The pin stands above the middle, so the middle of the map moves up to it. */
  const bringUnderPin = useCallback(
    (position?: Coordinates) => {
      if (!map || !foot.current) return;
      const { y, height } = footOn(map, foot.current);
      frameMap(map, { left: 0, bottom: height - 2 * y }, position, {
        minZoom: PICK_ZOOM,
        room: 0,
      });
    },
    [map],
  );
  const { state, locate } = useDevicePosition((position) => {
    setAccuracy(position.accuracy);
    bringUnderPin(position);
  });
  const [first] = useState(start);

  useEffect(() => bringUnderPin(first ?? undefined), [bringUnderPin, first]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const use = () => {
    if (!map || !foot.current) return;
    const { x, y } = footOn(map, foot.current);
    const { lat, lng } = map.unproject([x, y]).wrap();
    onUse(roundCoordinates({ latitude: lat, longitude: lng }));
  };

  const warning =
    state === "denied"
      ? t("map:gps_denied")
      : state === "unavailable"
        ? t("gps_unavailable")
        : accuracy > WEAK_ACCURACY
          ? t("map:gps_weak", { metres: Math.round(accuracy) })
          : null;

  return createPortal(
    <div role="dialog" aria-label={t("pin_hint")}>
      <div className="pointer-events-none aim">
        <Pin category={category} footRef={foot} />
      </div>
      <div className="top justify-between lg:right-5">
        <p className="brief glass m-0">
          <BlipMark className="mark" />
          <span>{t("pin_hint")}</span>
        </p>
        <Button
          variant="hud"
          aria-label={t("common:actions.cancel")}
          onClick={onCancel}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <div className="bottom">
        {warning && (
          <p role="status" className="toast glass text-warn">
            <span>{warning}</span>
          </p>
        )}
        <div className="acts m-0">
          <Button variant="primary" autoFocus onClick={use}>
            {t("pin_use")}
          </Button>
          {state !== "denied" && (
            <Button
              disabled={state === "waiting"}
              onClick={() => void locate()}
            >
              {t(state === "waiting" ? "map:gps_waiting" : "here")}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
