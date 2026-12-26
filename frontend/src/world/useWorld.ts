import { positionAtom } from "@/atoms/position";
import { localDateTime } from "@/engine/time";
import { queries } from "@/Utils/request/queries";
import { joinWorld } from "@/world/joinWorld";
import type { World } from "@/world/types";
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useEffect, useMemo, useState } from "react";

const TICK_MS = 30_000;

/** The instant now. The arguments only say why it is read again. */
const readClock = (..._reasons: unknown[]) => new Date();

/** The timezone of the device, used until the user's own has loaded. */
const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Everything on the map right now. It changes when data changes, when the user
 * moves, and at least twice a minute.
 */
export function useWorld(): World {
  const missions = useQuery(queries.missions());
  const places = useQuery(queries.places());
  const events = useQuery(queries.events());
  const me = useQuery(queries.me());
  const position = useAtomValue(positionAtom);

  // The clock moves every 30 s and when the page is shown again. A new tick
  // or new data makes `readClock` run again, and so the world is read afresh.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const next = () => setTick((n) => n + 1);
    const timer = setInterval(next, TICK_MS);
    // Timers sleep while the phone is locked.
    document.addEventListener("visibilitychange", next);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", next);
    };
  }, []);
  const now = useMemo(
    () => readClock(tick, missions.data, events.data),
    [tick, missions.data, events.data],
  );

  const queried = [missions, places, events, me];
  const ready = queried.every((query) => query.data !== undefined);
  const failed = !ready && queried.some((query) => query.isError);
  const timezone = me.data?.timezone ?? deviceTimezone();

  return useMemo(() => {
    // Only the coordinates leave the atom, not the accuracy.
    const coordinates = position
      ? { latitude: position.latitude, longitude: position.longitude }
      : null;
    if (
      missions.data === undefined ||
      places.data === undefined ||
      events.data === undefined ||
      me.data === undefined
    ) {
      const instant = now.toISOString();
      return {
        ready: false,
        failed,
        now: instant,
        local_now: localDateTime(instant, timezone),
        timezone,
        missions: [],
        places: [],
        position: coordinates,
      };
    }
    return {
      ready: true,
      failed: false,
      ...joinWorld({
        missions: missions.data,
        places: places.data,
        events: events.data,
        now,
        timezone: me.data.timezone,
        position: coordinates,
      }),
    };
  }, [
    now,
    failed,
    timezone,
    missions.data,
    places.data,
    events.data,
    me.data,
    position,
  ]);
}
