/**
 * How well "ahead of me" works on winding roads: `npx tsx tests/fixtures/tracks/unlocking.ts`.
 * Not a test, but the reason for the numbers in `components/Area/auto/ahead.ts`. Each row is
 * 100 rides of 150 km, or 3 hours, in any direction, with one position every 2 seconds. The
 * limit of a day is left out.
 */
import {
  follow,
  headingOf,
  nextCell,
  type Track,
} from "@/components/Area/auto/ahead";
import { cellAt } from "@/map/areas";
import { rideFrom } from "./far.ts";

const RIDES = 100;
const percent = (part: number, all: number) =>
  `${((100 * part) / all).toFixed(0)}%`.padStart(9);

console.log(
  "m a second  bends    cells   2 min before  5 min before  median  asked, not entered",
);
for (const [speed, bends] of [
  [5, 40],
  [14, 30],
  [14, 50],
  [28, 20],
  [55, 10],
] as const) {
  const leads: number[] = [];
  let entered = 0;
  let unused = 0;
  for (let seed = 1; seed <= RIDES; seed++) {
    const minutes = Math.min(180, 150_000 / speed / 60);
    const start = { latitude: 45 + seed / 20, longitude: 5 + seed / 10 };
    const legs = [{ minutes, speed, bends, course: seed * 137.5 }];
    const steps = rideFrom(start, legs, { seed, every: 2 });
    const asked = new Map([[cellAt(start), -Infinity]]);
    const seen = new Set(asked.keys());
    let track: Track = [];
    for (const { fix, spot } of steps) {
      track = follow(track, fix, fix.at);
      const heading = headingOf(track);
      const next = heading && nextCell(heading, (at) => asked.has(cellAt(at)));
      if (next) asked.set(next, fix.at);
      const here = cellAt(spot);
      if (seen.has(here)) continue;
      seen.add(here);
      entered++;
      leads.push((fix.at - (asked.get(here) ?? Infinity)) / 60_000);
    }
    // What was asked for in the last 10 minutes may still be entered.
    const end = steps.at(-1)!.fix.at - 10 * 60_000;
    for (const [cell, at] of asked) if (!seen.has(cell) && at < end) unused++;
  }
  leads.sort((a, b) => a - b);
  const before = (least: number) =>
    percent(leads.filter((lead) => lead >= least).length, entered);
  console.log(
    `${String(speed).padStart(6)} ${`${bends}°`.padStart(9)} ${String(entered).padStart(8)}`,
    `${before(2)}     ${before(5)}  ${leads[leads.length >> 1]!.toFixed(1).padStart(9)}`,
    percent(unused, entered + unused),
  );
}
