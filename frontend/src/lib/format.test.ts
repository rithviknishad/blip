import {
  dayText,
  distanceText,
  endText,
  roughDistance,
  whenText,
} from "@/lib/format";
import { bearingBetween, metresBetween } from "@/lib/geo";
import { describe, expect, it } from "vitest";

const NOW = "2026-12-28T06:20"; // a Monday

it.each([
  [0, "0 m"],
  [694, "690 m"],
  [994, "990 m"],
  [996, "1.0 km"],
  [1240, "1.2 km"],
])("%d metres is %s", (metres, text) => {
  expect(distanceText(metres)).toBe(text);
});

it.each([
  [20, "about 100 m"],
  [694, "about 700 m"],
  [949, "about 900 m"],
  [950, "about 1 km"],
  [2400, "about 2 km"],
])("for the AI, %d metres is %s", (metres, text) => {
  expect(roughDistance(metres)).toBe(text);
});

describe("moments", () => {
  it.each([
    ["2026-12-28T06:40", "6:40 AM"],
    ["2026-12-29T10:00", "tomorrow, 10:00 AM"],
    ["2027-01-01T21:30", "Friday, 9:30 PM"],
    ["2027-01-05T00:15", "5 January, 12:15 AM"],
    ["2026-12-27T19:00", "yesterday, 7:00 PM"],
  ])("%s is %s", (local, text) => {
    expect(whenText(local, NOW)).toBe(text);
  });

  it.each([
    ["2026-12-28T13:00", "1:00 PM"],
    ["2026-12-29T00:00", "today"],
    ["2026-12-31T00:00", "Wednesday"],
    ["2027-01-01T00:15", "Friday, 12:15 AM"],
  ])("something that ends at %s ends %s", (local, text) => {
    expect(endText(local, NOW)).toBe(text);
  });

  it("names a day alone", () => {
    expect(dayText("2026-12-26T00:00", NOW)).toBe("Saturday");
    expect(dayText("2026-12-28T00:00", NOW)).toBe("today");
  });
});

describe("on the ground", () => {
  const start = { latitude: 10, longitude: 76 };

  it("measures a straight line", () => {
    const north = { latitude: 10.01, longitude: 76 };
    expect(metresBetween(start, north)).toBeCloseTo(1112, 0);
    expect(metresBetween(start, start)).toBe(0);
  });

  it("knows the direction", () => {
    expect(bearingBetween(start, { latitude: 11, longitude: 76 })).toBe(0);
    expect(bearingBetween(start, { latitude: 10, longitude: 77 })).toBeCloseTo(
      89.9,
      1,
    );
    expect(bearingBetween(start, { latitude: 9, longitude: 76 })).toBe(180);
  });
});
