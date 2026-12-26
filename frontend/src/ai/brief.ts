/**
 * The brief: one checked sentence about what to do next. The app never shows
 * an AI answer that fails `checkBrief`.
 */
import { buildSnapshot } from "@/ai/snapshot";
import type { Brief } from "@/ai/types";
import aiApi from "@/types/ai/aiApi";
import query from "@/Utils/request/query";
import type { World } from "@/world/types";

const BRIEF_MS = 6_000;
const BRIEF_STATUSES = ["active", "overdue", "available", "upcoming"];

/** Is there anything today to put in a brief? */
export function canBrief(world: World): boolean {
  return world.missions.some((mission) =>
    BRIEF_STATUSES.includes(mission.derived.status),
  );
}

/** Null when the answer names no mission that can be shown. Unknown IDs leave `order`. */
export function checkBrief(brief: Brief, world: World): Brief | null {
  if (
    typeof brief.headline !== "string" ||
    brief.headline.trim() === "" ||
    typeof brief.reason !== "string" ||
    !Array.isArray(brief.order)
  )
    return null;
  const next = world.missions.find(
    (mission) => mission.id === brief.next_mission_id,
  );
  if (!next || !BRIEF_STATUSES.includes(next.derived.status)) return null;
  const known = new Set(world.missions.map((mission) => mission.id));
  return {
    headline: brief.headline,
    next_mission_id: brief.next_mission_id,
    reason: brief.reason,
    order: brief.order.filter((id) => typeof id === "string" && known.has(id)),
  };
}

/**
 * Changes only when the answer could change: the missions that are not
 * dormant, with their status, and the local date. The clock alone is not in it.
 */
export function briefKey(world: World): string {
  const states = world.missions
    .filter((mission) => mission.derived.status !== "dormant")
    .map((mission) => `${mission.id}:${mission.derived.status}`)
    .sort();
  return [world.local_now.slice(0, 10), ...states].join("|");
}

/** Null after any failure, a timeout included. */
export async function fetchBrief(
  world: World,
  signal?: AbortSignal,
): Promise<Brief | null> {
  if (!canBrief(world)) return null;
  try {
    const timeout = AbortSignal.timeout(BRIEF_MS);
    const brief = await query(aiApi.brief, {
      body: { snapshot: buildSnapshot(world) },
    })({
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    return checkBrief(brief, world);
  } catch {
    return null;
  }
}
