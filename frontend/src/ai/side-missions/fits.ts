/**
 * What is open and close enough for the time there is. The app decides this
 * before the AI is asked, so the AI can't send anybody to a closed door.
 */
import { minutesBetween, plusMinutes } from "@/ai/side-missions/freeTime";
import { closingAfter } from "@/ai/side-missions/hours";
import type { LocalDateTime } from "@/engine/types";
import type { OpeningRule, PlaceCategory } from "@/types/place/place";

/** On foot, in a straight line: streets are about a third longer. */
const METRES_A_MINUTE = 60;
/** The way there takes at most this share of the time, and so does the way back. */
const SHARE_OF_THE_WAY = 1 / 4;
/** Farther than this is no walk. The route goes by car from here on, too. */
const FARTHEST = 3000;
/** It stays open at least so long after they arrive. */
const STAY_MINUTES = 20;

/** How far away something may be, in metres, for so many minutes. */
export const reachOf = (minutes: number) =>
  Math.min(FARTHEST, minutes * SHARE_OF_THE_WAY * METRES_A_MINUTE);

/**
 * The map knows no opening hours, so these stand in for them. They are never
 * shown or told: they only keep a museum out of the evening.
 */
const USUAL_HOURS: Partial<Record<PlaceCategory, [string, string]>> = {
  outdoors: ["06:00", "20:00"],
  food: ["08:00", "20:00"],
  culture: ["10:00", "17:00"],
  shop: ["09:00", "18:00"],
};
const EVERY_DAY: OpeningRule["days"] = [1, 2, 3, 4, 5, 6, 7];

export const usualHours = (category: PlaceCategory): OpeningRule[] => {
  const [open, close] = USUAL_HOURS[category] ?? ["10:00", "17:00"];
  return [{ days: EVERY_DAY, open, close }];
};

/**
 * Whether it is worth going there now: close enough, open now, and still open
 * for a while after they arrive. No rules mean always open.
 */
export function fits(
  { metres, rules }: { metres: number; rules: readonly OpeningRule[] },
  now: LocalDateTime,
  minutes: number,
): { closes: LocalDateTime | null } | null {
  if (metres > reachOf(minutes)) return null;
  if (rules.length === 0) return { closes: null };
  const closes = closingAfter(rules, now);
  if (closes === null) return null;
  const arrives = plusMinutes(now, Math.ceil(metres / METRES_A_MINUTE));
  return minutesBetween(arrives, closes) < STAY_MINUTES ? null : { closes };
}
