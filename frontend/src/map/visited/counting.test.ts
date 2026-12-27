import { START, type Fix } from "@/location/arrival";
import { fixesOf, type Track } from "@/location/track";
import { geoJsonOf, NOWHERE, spotsNear, visit } from "@/map/visited/cells";
import { countPosition } from "@/map/visited/counting";
import expected from "@/map/visited/expectedCells.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const NOON = Date.parse("2026-12-29T12:00:00+05:30");
const M_PER_DEGREE = 111_195;

/** A position after so many seconds, so many metres to the north. */
const fix = (seconds: number, north: number, accuracy = 10): Fix => ({
  at: NOON + seconds * 1000,
  latitude: 10 + north / M_PER_DEGREE,
  longitude: 76,
  accuracy,
});

/** Which of these positions count, each taken in at the moment it was taken. */
function counted(fixes: readonly Fix[], late = 0) {
  let state = START;
  return fixes.filter((one) => {
    const next = countPosition(state, one, one.at + late);
    state = next.state;
    return next.here !== null;
  });
}
const ride = (metresASecond: number, seconds: number) =>
  Array.from({ length: seconds }, (_, i) => fix(i, i * metresASecond));

describe("which positions count", () => {
  it("not the first one, because nobody knows yet how fast I am", () => {
    const fixes = ride(1, 5);
    expect(counted(fixes)).toEqual(fixes.slice(1));
  });

  it("only at under 40 m a second", () => {
    expect(counted(ride(39, 60))).toHaveLength(59);
    expect(counted(ride(41, 60))).toEqual([]);
  });

  it("never in a plane, however long it takes", () => {
    expect(counted(ride(240, 3600))).toEqual([]);
  });

  it("not when it is rough, or old", () => {
    expect(counted([fix(0, 0), fix(1, 1, 60), fix(2, 2, 59)])).toEqual([
      fix(2, 2, 59),
    ]);
    expect(counted(ride(1, 5), 29_000)).toHaveLength(4);
    expect(counted(ride(1, 5), 31_000)).toEqual([]);
  });

  it("not where a jump leads, and at once again when it is over", () => {
    const there = [3, 4, 5].map((second) => fix(second, 5000));
    const back = fix(6, 6);
    const fixes = [fix(0, 0), fix(1, 1), fix(2, 2), ...there, back];
    expect(counted(fixes)).toEqual([fix(1, 1), fix(2, 2), back]);
  });

  it("not the first one after a gap", () => {
    const fixes = [fix(0, 0), fix(1, 1), fix(32, 900), fix(33, 901)];
    expect(counted(fixes)).toEqual([fix(1, 1), fix(33, 901)]);
  });
});

describe("the tracks of 3A", () => {
  const track = (name: string) =>
    fixesOf(
      JSON.parse(
        readFileSync(
          join(
            import.meta.dirname,
            `../../../tests/fixtures/tracks/${name}.json`,
          ),
          "utf8",
        ),
      ) as Track,
    );
  const cells = (fixes: readonly Fix[]) =>
    geoJsonOf(visit(NOWHERE, counted(fixes).flatMap(spotsNear)).visited)
      .features.map(({ id }) => id)
      .sort();

  // The expected cells come from `docs/evidence/phase-3/3b/expected.py`, which
  // follows the words of the packets and shares no code with the app.
  it.each(["walk", "ride"] as const)("%s gives the expected cells", (name) => {
    const fixes = track(name);
    expect(cells(fixes)).toEqual(expected[name]);
    const third = fixes.filter(({ at }) => (at - fixes[0]!.at) % 3000 === 0);
    expect(third.length).toBeLessThan(fixes.length / 2);
    expect(cells(third)).toEqual(expected[`${name}_every_third`]);
  });

  it("walk has no trace of the market, where the position jumped to", () => {
    const market = "18/186602/123783";
    expect(expected.ride).toContain(market);
    const jumped = track("walk").flatMap(spotsNear);
    const all = geoJsonOf(visit(NOWHERE, jumped).visited).features;
    expect(all.map(({ id }) => id)).toContain(market);
    expect(cells(track("walk"))).not.toContain(market);
  });
});
