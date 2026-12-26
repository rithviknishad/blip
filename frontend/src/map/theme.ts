import { mapThemeSettingAtom, type MapTheme } from "@/atoms/map";
import { useSignedIn } from "@/hooks/useSignedIn";
import { minuteOfDay } from "@/lib/dates";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";

const at = (hour: number, minute: number) => hour * 60 + minute;

/** The hours of the approved prototype. Before the first one it is night. */
const THEME_STARTS: readonly (readonly [minute: number, theme: MapTheme])[] = [
  [at(5, 30), "sunset"],
  [at(6, 45), "day"],
  [at(17, 15), "sunset"],
  [at(19, 0), "night"],
];

/** The theme for an instant, in the given timezone or else the device's. */
export function themeForTime(time: Date, timezone?: string): MapTheme {
  const minute = minuteOfDay(time, timezone);
  return THEME_STARTS.findLast(([start]) => start <= minute)?.[1] ?? "night";
}

/** The theme to draw now: the user's choice, or else the one for the hour. */
export function useMapTheme(): MapTheme {
  const setting = useAtomValue(mapThemeSettingAtom);
  const { data: me } = useQuery({ ...queries.me(), enabled: useSignedIn() });
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (setting !== "auto") return;
    const update = () => setNow(new Date());
    update();
    const timer = setInterval(update, 60_000);
    // Timers sleep while the phone is locked.
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [setting]);

  return setting === "auto" ? themeForTime(now, me?.timezone) : setting;
}
