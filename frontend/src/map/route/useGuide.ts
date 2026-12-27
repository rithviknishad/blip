import type { DevicePosition } from "@/lib/geolocation";
import { groundAtom } from "@/map/mapAtom";
import { Guide } from "@/map/route/guide";
import { wayAtom } from "@/map/route/wayAtom";
import type { Coordinates } from "@/types/place/place";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useState } from "react";

/** Leads the user to a place while this is mounted. The line is in `wayAtom`. */
export function useGuide(
  user: DevicePosition | null,
  goal: Coordinates | null,
) {
  const show = useSetAtom(wayAtom);
  const ground = useAtomValue(groundAtom);
  const [guide] = useState(() => new Guide(show));
  const latitude = goal?.latitude;
  const longitude = goal?.longitude;

  useEffect(() => () => guide.stop(), [guide]);
  // An area that was unlocked brings its streets.
  useEffect(() => {
    if (ground) guide.mapChanged();
  }, [guide, ground]);
  useEffect(() => guide.moveTo(user), [guide, user]);
  useEffect(
    () =>
      guide.goTo(
        latitude === undefined || longitude === undefined
          ? null
          : { latitude, longitude },
      ),
    [guide, latitude, longitude],
  );
}
