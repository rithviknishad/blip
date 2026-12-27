import type { LngLat } from "@/map/route/findWay";
import {
  lengthOf,
  lineOf,
  placeOn,
  restOf,
  spot,
  spotAt,
} from "@/map/route/line";
import { describe, expect, it } from "vitest";

/** Metres east and north of 0, 0, where a degree is as long both ways. */
const DEGREE = 111_194.93;
const at = (east: number, north: number): LngLat => [
  east / DEGREE,
  north / DEGREE,
];
const user = (east: number, north: number) => spot(at(east, north));
const metresOf = ([x, y]: LngLat) => [
  Math.round(x * DEGREE),
  Math.round(y * DEGREE),
];

/** 1000 m east, 200 m north, and 1000 m back. */
const HAIRPIN = lineOf([at(0, 0), at(1000, 0), at(1000, 200), at(0, 200)]);

describe("a line", () => {
  it("knows how long it is, and where its middle is", () => {
    expect(lengthOf(HAIRPIN)).toBeCloseTo(2200, 0);
    expect(metresOf(spotAt(HAIRPIN, 1100))).toEqual([1000, 100]);
    expect(metresOf(spotAt(HAIRPIN, 0))).toEqual([0, 0]);
    expect(metresOf(spotAt(HAIRPIN, lengthOf(HAIRPIN)))).toEqual([0, 200]);
  });

  it("is cut off where the user is, beside it or on it", () => {
    const on = placeOn(HAIRPIN, user(400, 30));
    expect(on.away).toBeCloseTo(30, 0);
    expect(on.along).toBeCloseTo(400, 0);
    expect(restOf(HAIRPIN, on).map(metresOf)).toEqual([
      [400, 0],
      [1000, 0],
      [1000, 200],
      [0, 200],
    ]);
  });

  it("knows which side of a hairpin is meant from where the user was", () => {
    // Nearer to the way back, by the width of a street.
    const between = user(400, 110);
    expect(placeOn(HAIRPIN, between, 380).along).toBeCloseTo(400, 0);
    expect(placeOn(HAIRPIN, between, 1790).along).toBeCloseTo(1800, 0);
  });

  it("finds a user again who comes out of a tunnel, or who turns back", () => {
    expect(placeOn(HAIRPIN, user(900, 195), 100).along).toBeCloseTo(1300, 0);
    expect(placeOn(HAIRPIN, user(200, 0), 700).along).toBeCloseTo(200, 0);
  });

  it("is a point at its end", () => {
    const on = placeOn(HAIRPIN, user(-50, 200), 2100);
    expect(on.along).toBeCloseTo(2200, 0);
    expect(restOf(HAIRPIN, on).map(metresOf)).toEqual([
      [0, 200],
      [0, 200],
    ]);
  });

  it("may be a line between two points at the same spot", () => {
    const dot = lineOf([at(5, 5), at(5, 5)]);
    expect(lengthOf(dot)).toBe(0);
    expect(metresOf(spotAt(dot, 0))).toEqual([5, 5]);
    expect(placeOn(dot, user(5, 15)).away).toBeCloseTo(10, 0);
  });
});
