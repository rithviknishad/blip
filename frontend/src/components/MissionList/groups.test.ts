import {
  derivedOf,
  missionOf,
  worldOf,
} from "@/components/MissionCard/fixtures";
import { groupMissions } from "@/components/MissionList/groups";
import type { MissionKind } from "@/types/mission/mission";
import type { World } from "@/world/types";
import { describe, expect, it } from "vitest";

const titles = (groups: ReturnType<typeof groupMissions>) =>
  groups.map(({ key, missions }) => [key, missions.map(({ title }) => title)]);

describe("groupMissions", () => {
  it("puts each status in its group, in the order of the list", () => {
    const world = worldOf([
      missionOf("1", "Other", derivedOf("dormant")),
      missionOf("2", "Done", derivedOf("done")),
      missionOf("3", "Skipped", derivedOf("skipped")),
      missionOf("4", "Missed", derivedOf("missed")),
      missionOf(
        "5",
        "Locked",
        derivedOf("locked", { reason: "waiting_for", waiting_for: ["3"] }),
      ),
      missionOf("6", "Later", derivedOf("upcoming")),
      missionOf("7", "Available", derivedOf("available")),
      missionOf("8", "Overdue", derivedOf("overdue")),
      missionOf("9", "Active", derivedOf("active")),
    ]);
    expect(titles(groupMissions(world, []))).toEqual([
      ["group_now", ["Active", "Overdue", "Available"]],
      ["group_later", ["Later"]],
      ["group_locked", ["Locked"]],
      ["group_done", ["Done", "Missed", "Skipped"]],
      ["group_other", ["Other"]],
    ]);
  });

  it("leaves out the groups that are empty", () => {
    const world = worldOf([missionOf("1", "Later", derivedOf("upcoming"))]);
    expect(titles(groupMissions(world, []))).toEqual([
      ["group_later", ["Later"]],
    ]);
    expect(groupMissions(worldOf([]), [])).toEqual([]);
  });

  it("puts an active mission before an overdue one, and both before the rest", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Available early",
        derivedOf("available", { starts_at: "2026-12-28T05:00" }),
      ),
      missionOf(
        "2",
        "Overdue",
        derivedOf("overdue", { starts_at: "2026-12-20T05:00" }),
      ),
      missionOf(
        "3",
        "Active late",
        derivedOf("active", { starts_at: "2026-12-28T09:00" }),
      ),
    ]);
    expect(titles(groupMissions(world, []))[0]).toEqual([
      "group_now",
      ["Active late", "Overdue", "Available early"],
    ]);
  });

  it("orders by start, then by title, and puts a missing start last", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Bravo",
        derivedOf("upcoming", { starts_at: "2026-12-28T10:00" }),
      ),
      missionOf("2", "Zulu", derivedOf("upcoming")),
      missionOf(
        "3",
        "Alpha",
        derivedOf("upcoming", { starts_at: "2026-12-28T10:00" }),
      ),
      missionOf(
        "4",
        "Early",
        derivedOf("upcoming", { starts_at: "2026-12-28T08:00" }),
      ),
    ]);
    expect(titles(groupMissions(world, []))[0]).toEqual([
      "group_later",
      ["Early", "Alpha", "Bravo", "Zulu"],
    ]);
  });

  it("orders dormant missions by their unlock, with no unlock last", () => {
    const world = worldOf([
      missionOf("1", "No unlock", derivedOf("dormant")),
      missionOf(
        "2",
        "Later unlock",
        derivedOf("dormant", { unlocks_at: "2026-12-30T09:00" }),
      ),
      missionOf(
        "3",
        "Soon unlock",
        derivedOf("dormant", { unlocks_at: "2026-12-29T09:00" }),
      ),
    ]);
    expect(titles(groupMissions(world, []))).toEqual([
      ["group_other", ["Soon unlock", "Later unlock", "No unlock"]],
    ]);
  });

  it("leaves out the missions of hidden kinds", () => {
    const world = worldOf([
      missionOf("1", "Main", derivedOf("available"), { kind: "main" }),
      missionOf("2", "Chore", derivedOf("available"), { kind: "chore" }),
      missionOf("3", "Explore", derivedOf("dormant"), { kind: "exploration" }),
    ]);
    expect(titles(groupMissions(world, ["chore", "exploration"]))).toEqual([
      ["group_now", ["Main"]],
    ]);
    expect(groupMissions(world, ["main", "chore", "exploration"])).toEqual([]);
  });

  it("puts what is left of the chapter in focus before the rest of the day", () => {
    const inChapter = (...args: Parameters<typeof missionOf>) => ({
      ...missionOf(...args),
      chapter: "trip",
    });
    const missions = [
      missionOf("1", "Ferry", derivedOf("overdue")),
      inChapter("2", "Lunch", derivedOf("locked")),
      inChapter("3", "Arrive", derivedOf("available")),
      inChapter("4", "Pack", derivedOf("done")),
      { ...missionOf("5", "Box", derivedOf("available")), chapter: "move" },
    ];
    const trip = { id: "trip" } as World["focus"];
    const grouped = (hidden: MissionKind[] = []) =>
      titles(groupMissions({ ...worldOf(missions), focus: trip }, hidden));
    expect(grouped()).toEqual([
      ["group_chapter", ["Arrive", "Lunch"]],
      ["group_now", ["Ferry", "Box"]],
      ["group_done", ["Pack"]],
    ]);
    // Its name stays, because it is the way to it.
    expect(grouped(["main"])).toEqual([["group_chapter", []]]);
  });
});
