/**
 * The brief: asked once per change of the day, and kept for 10 minutes. Null
 * whenever there is no checked brief. Packet 1K.
 */
import { briefKey, canBrief, fetchBrief } from "@/ai/brief";
import { briefNextAtom } from "@/atoms/hud";
import { useAiMode } from "@/components/Director/useDirector";
import { useWorld } from "@/world/useWorld";
import { useQuery } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { useEffect } from "react";

export function useBrief() {
  const world = useWorld();
  // The brief waits for the status to answer, and never asks while AI is off or over its limit.
  const { enabled: aiOn, answered } = useAiMode();
  const enabled = aiOn && answered && world.ready && canBrief(world);
  const brief = useQuery({
    queryKey: ["brief", briefKey(world)],
    queryFn: ({ signal }) => fetchBrief(world, signal),
    enabled,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const data = enabled ? (brief.data ?? null) : null;
  const next = data?.next_mission_id ?? null;
  const setNext = useSetAtom(briefNextAtom);
  useEffect(() => setNext(next), [next, setNext]);
  return data;
}
