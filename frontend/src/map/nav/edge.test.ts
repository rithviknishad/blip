import { edgeArrow, freeArea } from "@/map/nav/edge";
import { describe, expect, it } from "vitest";

const phone = { width: 390, height: 844 };
const area = freeArea({
  size: phone,
  insets: { left: 0, bottom: 0 },
  docked: false,
});

describe("freeArea", () => {
  it("keeps the phone's room free", () => {
    expect(area).toEqual({ left: 68, top: 170, right: 266, bottom: 674 });
  });

  it("keeps the docked room free", () => {
    expect(
      freeArea({
        size: { width: 1280, height: 800 },
        insets: { left: 0, bottom: 0 },
        docked: true,
      }),
    ).toEqual({ left: 456, top: 130, right: 1212, bottom: 690 });
  });

  it("makes room for a panel on the left and at the bottom", () => {
    expect(
      freeArea({
        size: phone,
        insets: { left: 100, bottom: 300 },
        docked: false,
      }),
    ).toEqual({ left: 168, top: 170, right: 266, bottom: 844 - 344 });
  });

  it("makes room for a long line of Blip at the top", () => {
    const insets = { left: 0, top: 204, bottom: 0 };
    expect(freeArea({ size: phone, insets, docked: false }).top).toBe(230);
    expect(
      freeArea({ size: phone, insets: { ...insets, top: 58 }, docked: false }),
    ).toEqual(area);
  });

  it("stays beside the card on the right of a wide screen, and not of a phone", () => {
    const insets = { left: 0, bottom: 0 };
    const size = { width: 1440, height: 900 };
    // The card is 356 wide with its gap, and half of the arrow about 45.
    const { right } = freeArea({ size, insets, docked: true, hasCard: true });
    expect(right).toBeLessThanOrEqual(1440 - 356 - 45);
    expect(
      freeArea({ size: phone, insets, docked: false, hasCard: true }),
    ).toEqual(area);
  });

  it("keeps the default when the panel needs less", () => {
    expect(
      freeArea({
        size: phone,
        insets: { left: 0, bottom: 20 },
        docked: false,
      }),
    ).toEqual(area);
  });
});

describe("edgeArrow", () => {
  it("is on the right border for 90 degrees", () => {
    expect(edgeArrow({ point: null, area, angle: 90 })).toEqual({
      x: 266,
      y: 422,
      angle: 90,
    });
  });

  it("is on the top border for 0 degrees", () => {
    expect(edgeArrow({ point: null, area, angle: 0 })).toEqual({
      x: 167,
      y: 170,
      angle: 0,
    });
  });

  it("is on the bottom border for 180 degrees", () => {
    const arrow = edgeArrow({ point: null, area, angle: 180 });
    expect(arrow?.x).toBeCloseTo(167);
    expect(arrow?.y).toBeCloseTo(674);
  });

  it("is on the left border for 270 degrees", () => {
    const arrow = edgeArrow({ point: null, area, angle: 270 });
    expect(arrow?.x).toBeCloseTo(68);
    expect(arrow?.y).toBeCloseTo(422);
  });

  it("is in the corner where the ray leaves at about 21 degrees", () => {
    const corner = Math.atan2(99, 252) * (180 / Math.PI);
    const arrow = edgeArrow({ point: null, area, angle: corner });
    expect(arrow?.x).toBeCloseTo(266);
    expect(arrow?.y).toBeCloseTo(170);
  });

  it("is on the right border at 45 degrees, above the middle", () => {
    const arrow = edgeArrow({ point: null, area, angle: 45 });
    expect(arrow?.x).toBeCloseTo(266);
    expect(arrow?.y).toBeCloseTo(323);
  });

  it("is on the border at an angle between the sides", () => {
    const arrow = edgeArrow({ point: null, area, angle: 60 });
    expect(arrow?.x).toBeCloseTo(266);
    expect(arrow?.y).toBeGreaterThan(170);
    expect(arrow?.y).toBeLessThan(422);
  });

  it("is null for a target inside the area", () => {
    expect(
      edgeArrow({ point: { x: 200, y: 400 }, area, angle: 90 }),
    ).toBeNull();
    expect(edgeArrow({ point: { x: 68, y: 170 }, area, angle: 0 })).toBeNull();
  });

  it("is outside the area just beyond each side", () => {
    expect(
      edgeArrow({ point: { x: 267, y: 400 }, area, angle: 90 }),
    ).not.toBeNull();
    expect(
      edgeArrow({ point: { x: 200, y: 169 }, area, angle: 0 }),
    ).not.toBeNull();
    expect(
      edgeArrow({ point: { x: 67, y: 400 }, area, angle: 270 }),
    ).not.toBeNull();
    expect(
      edgeArrow({ point: { x: 200, y: 675 }, area, angle: 180 }),
    ).not.toBeNull();
  });

  it("is null for a point and an angle that point inside the area", () => {
    expect(edgeArrow({ point: { x: 167, y: 422 }, area, angle: 0 })).toBeNull();
  });

  it("uses the area with a left and a bottom inset", () => {
    const panel = freeArea({
      size: phone,
      insets: { left: 100, bottom: 300 },
      docked: false,
    });
    const arrow = edgeArrow({ point: null, area: panel, angle: 270 });
    expect(arrow?.x).toBeCloseTo(168);
    expect(arrow?.y).toBeCloseTo(335);
    expect(edgeArrow({ point: null, area: panel, angle: 180 })?.y).toBe(500);
  });

  it("uses the docked area", () => {
    const docked = freeArea({
      size: { width: 1280, height: 800 },
      insets: { left: 0, bottom: 0 },
      docked: true,
    });
    expect(edgeArrow({ point: null, area: docked, angle: 270 })?.x).toBe(456);
  });

  it("a target out of the map's bounds gets an arrow in its direction", () => {
    expect(edgeArrow({ point: null, area, angle: 200 })).not.toBeNull();
  });

  it("uses the middle of the two when a panel leaves no room below", () => {
    expect(
      freeArea({
        size: { width: 667, height: 375 },
        insets: { left: 0, bottom: 232 },
        docked: false,
      }),
    ).toEqual({ left: 68, top: 134.5, right: 543, bottom: 134.5 });
  });

  it("uses the middle of the two when a panel leaves no room across", () => {
    expect(
      freeArea({
        size: { width: 100, height: 844 },
        insets: { left: 0, bottom: 0 },
        docked: false,
      }),
    ).toEqual({ left: 22, top: 170, right: 22, bottom: 674 });
  });
});
