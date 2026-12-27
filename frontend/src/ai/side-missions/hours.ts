/** When a place that is open closes. The engine only needs to know that it is open. */
import { nextOpening } from "@/engine/occurrence";
import { addDays, atTime, dateOf, isoWeekday } from "@/engine/time";
import type { LocalDateTime } from "@/engine/types";
import type { OpeningRule, PlaceRead } from "@/types/place/place";

/** When it closes, or null when it is closed at that moment. */
export function closingAfter(rules: readonly OpeningRule[], at: LocalDateTime) {
  const today = dateOf(at);
  let latest: LocalDateTime | null = null;
  // One of yesterday may still be open, if it closes after midnight.
  for (const day of [addDays(today, -1), today])
    for (const rule of rules) {
      if (!rule.days.includes(isoWeekday(day))) continue;
      const crosses = rule.close <= rule.open;
      const end = atTime(crosses ? addDays(day, 1) : day, rule.close);
      if (atTime(day, rule.open) > at || at >= end) continue;
      if (latest === null || end > latest) latest = end;
    }
  return latest;
}

/**
 * The last chance before `end`: the place may close before then, and not open
 * again. "Post the parcel today" ends when the post office does.
 */
export function lastChance(
  place: PlaceRead | null,
  now: LocalDateTime,
  end: LocalDateTime,
): LocalDateTime {
  const closes = place && closingAfter(place.opening_rules, now);
  if (!closes || closes >= end) return end;
  const again = nextOpening(place, closes);
  return again !== null && again < end ? end : closes;
}
