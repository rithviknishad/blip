import { testWorldWithChapter } from "@/components/Chapter/fixtures";
import {
  notTickedText,
  openItems,
  startedText,
} from "@/components/Checklist/notTicked";
import { describe, expect, it } from "vitest";

const world = testWorldWithChapter();
const find = (title: string) =>
  world.missions.find((mission) => mission.title === title)!;
const jetty = find("Hang lanterns at the jetty");

describe("what is not ticked", () => {
  it("is first of the mission, then of its chapter", () => {
    expect(openItems(jetty, world)).toEqual([
      "Scissors",
      "Step ladder",
      "Camera with a full battery",
      "Warm jacket",
    ]);
  });

  it("names three, and counts the rest", () => {
    expect(notTickedText(jetty, world)).toBe(
      "Not ticked: Scissors, Step ladder, Camera with a full battery and 1 more",
    );
    expect(startedText({ ...jetty, checklist: [] }, world)).toBe(
      "Started. Not ticked: Camera with a full battery, Warm jacket",
    );
  });

  it("is not said when there is nothing", () => {
    const ferry = find("Catch the ferry");
    expect(notTickedText(ferry, world)).toBeNull();
    expect(startedText(ferry, world)).toBe("Catch the ferry started");
  });
});
