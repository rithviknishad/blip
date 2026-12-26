/**
 * The dates that finishing or skipping can count for. The API writes down any date, and one
 * on which the mission does not happen changes nothing: the mission would stay open while
 * the agent says that it is done.
 */
import { quoted } from "./words.ts";
import type { Day } from "./world.ts";
import { nextDays } from "@/ai/snapshot";
import { occursOn } from "@/engine/occurrence";
import type { WorldMission } from "@/world/types";

interface Asked {
  name: string;
  args: unknown;
}

/** What is wrong with a date, or null when the mission happens on it. */
function problemWith(mission: WorldMission, date: string, day: Day) {
  if (mission.recurrence.type === "once")
    return date === mission.starts_on
      ? null
      : `${quoted(mission.title)} happens once and counts for ${mission.starts_on}, also when it is done on another day. Leave out occurrence_date.`;
  if (occursOn(mission, date)) return null;
  const next = nextDays(mission, day.local_now.slice(0, 10))
    .slice(0, 3)
    .map((turn) => turn.date);
  return `${quoted(mission.title)} does not happen on ${date}. ${
    next.length > 0
      ? `Its next dates are ${next.join(", ")}.`
      : "See its dates with get_mission."
  }`;
}

/** The first command that would count for a date without a turn. */
export function wrongDate(commands: readonly Asked[], day: Day) {
  const changed = new Set<string>();
  for (const [index, { name, args }] of commands.entries()) {
    const { mission_id: id = "", occurrence_date: date } = args as {
      mission_id?: string;
      occurrence_date?: string;
    };
    const mission = day.missions.find((item) => item.id === id);
    if ((name === "complete" || name === "skip") && mission && date) {
      // An earlier command of the same call can give the mission this date.
      const problem = changed.has(id) ? null : problemWith(mission, date, day);
      if (problem) return { index, problem };
    }
    if (name === "set_days" || name === "update_mission") changed.add(id);
  }
  return null;
}
