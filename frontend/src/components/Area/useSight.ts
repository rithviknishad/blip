import { mapInsetsAtom } from "@/atoms/map";
import { sightOf, type Sight } from "@/components/Area/sight";
import { getConfig } from "@/config";
import type { Rect } from "@/map/areas";
import { mapAtom } from "@/map/mapAtom";
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";

/** What is on the screen, each time the map comes to rest. */
export function useSight() {
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const [sight, setSight] = useState<Sight | null>(null);
  useEffect(() => {
    if (!map) return;
    const look = () => setSight(sightOf(map, insets));
    const frame = requestAnimationFrame(look);
    map.on("moveend", look);
    map.on("resize", look);
    return () => {
      cancelAnimationFrame(frame);
      map.off("moveend", look);
      map.off("resize", look);
    };
  }, [map, insets]);
  return sight;
}

/**
 * The ground of the one map file of an older installation, which counts as
 * unlocked. Null without one, and undefined until its header is read.
 */
export function useOldCity(): Rect | null | undefined {
  const { tiles_url: file } = getConfig();
  const { data, isError } = useQuery({
    queryKey: ["old-city", file],
    queryFn: async () => {
      const { absolute, groundOf } = await import("@/map/tiles");
      return (await groundOf(absolute(file!))).rect;
    },
    enabled: !!file,
    staleTime: Infinity,
  });
  return !file || isError ? null : data;
}
