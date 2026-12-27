import type { Drawn } from "@/map/route/guide";
import { useDistanceTo, wayAtom } from "@/map/route/wayAtom";
import { renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, describe, expect, it } from "vitest";

const store = getDefaultStore();
const JETTY = { latitude: 10, longitude: 76 };
const drawn = (metres: number | null) =>
  ({ goal: { ...JETTY }, metres }) as Drawn;

afterEach(() => store.set(wayAtom, null));

describe("the distance of a place", () => {
  it.each([
    ["the straight line, when no way is drawn", null, JETTY, 700, 700],
    ["the way, when one leads there", drawn(1200), JETTY, 700, 1200],
    [
      "the straight line, when it is the one drawn",
      drawn(null),
      JETTY,
      700,
      700,
    ],
    [
      "the straight line to another place",
      drawn(1200),
      { ...JETTY, latitude: 11 },
      700,
      700,
    ],
    ["nothing without a place", drawn(1200), null, null, null],
    ["nothing without a position", drawn(1200), JETTY, null, null],
  ])("is %s", (_name, way, place, metres, shown) => {
    store.set(wayAtom, way);
    const { result } = renderHook(useDistanceTo);
    expect(result.current(place, metres)).toBe(shown);
  });
});
