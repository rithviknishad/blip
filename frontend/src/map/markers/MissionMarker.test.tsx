import { MissionMarker } from "@/map/markers/MissionMarker";
import type { WorldMission } from "@/world/types";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// jsdom reports WebKit animation names, so React listens for
// "webkitAnimationEnd" rather than "animationend". Browsers send both.
function animationEnd(element: Element, animationName: string) {
  const event = new Event("webkitAnimationEnd", { bubbles: true });
  Object.assign(event, { animationName });
  act(() => {
    element.dispatchEvent(event);
  });
}

afterEach(cleanup);
const mission = {
  id: "m1",
  title: "A title",
  kind: "main",
  derived: { status: "available" },
} as unknown as WorldMission;

describe("MissionMarker", () => {
  it("adds the class unlock once, and removes it when its animation ends", () => {
    const { container, rerender } = render(
      <MissionMarker
        mission={mission}
        selected={false}
        landed={0}
        unlocked={0}
        onSelect={vi.fn()}
      />,
    );
    const button = container.querySelector("button");
    if (!button) throw new Error("no button");
    rerender(
      <MissionMarker
        mission={mission}
        selected={false}
        landed={0}
        unlocked={1}
        onSelect={vi.fn()}
      />,
    );
    // A new count makes the button again, so take it from the page afresh.
    const current = container.querySelector("button");
    if (!current) throw new Error("no button");
    expect(current.classList.contains("unlock")).toBe(true);
    animationEnd(current, "unlock");
    expect(current.classList.contains("unlock")).toBe(false);
  });
});
