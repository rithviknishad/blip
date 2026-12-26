import { CLOSEST, FARTHEST, openingZoom } from "@/components/Hud/openingZoom";
import { describe, expect, it } from "vitest";

describe("openingZoom", () => {
  it("shows a mission 1.2 km away near the edge of a phone", () => {
    const zoom = openingZoom(1200, 10, 390);
    expect(zoom).toBeCloseTo(13.13, 1);
    // One level closer halves the distance that fits.
    expect(openingZoom(600, 10, 390)).toBeCloseTo(zoom + 1, 5);
  });

  it("stays at the streets when the mission is near, here, or nowhere", () => {
    expect(openingZoom(50, 10, 390)).toBe(CLOSEST);
    expect(openingZoom(0, 10, 390)).toBe(CLOSEST);
    expect(openingZoom(null, 10, 390)).toBe(CLOSEST);
  });

  it("does not leave the town for a mission far away", () => {
    expect(openingZoom(80_000, 10, 390)).toBe(FARTHEST);
  });

  it("comes closer on a large screen, which holds more", () => {
    expect(openingZoom(1200, 10, 900)).toBeGreaterThan(
      openingZoom(1200, 10, 390),
    );
  });
});
