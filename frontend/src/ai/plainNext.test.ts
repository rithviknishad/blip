import { plainLine } from "@/ai/plainLine";
import { plainNext } from "@/ai/plainNext";
import { idOf, mission, world } from "@/ai/testWorld";
import type { World, WorldMission } from "@/world/types";
import { describe, expect, it } from "vitest";

const NOW = "2026-12-28T06:20";
const at = (time: string) => `2026-12-28T${time}`;

describe("plainNext with a chapter in focus", () => {
  const chapter = idOf(1, 7);
  const focus = { id: chapter } as World["focus"];
  const open = (n: number, patch: Parameters<typeof mission>[1] = {}) =>
    mission(n, { derived: { status: "available" }, ...patch });
  const next = (...missions: WorldMission[]) =>
    plainNext(world({ local_now: NOW, missions, focus }))?.id;

  it("takes its missions first, but never against a rule above", () => {
    const own = open(2, { chapter });
    expect(next(open(1), own)).toBe(idOf(2));
    expect(next(open(1, { kind: "main" }), own)).toBe(idOf(1));
    expect(
      next(open(1, { kind: "main" }), open(3, { kind: "main", chapter }), own),
    ).toBe(idOf(3));
    expect(next(open(1, { derived: { status: "overdue" } }), own)).toBe(
      idOf(1),
    );
  });

  it("does not let something run out for it", () => {
    const own = open(2, { chapter });
    const until = (ends_at: string) =>
      open(1, { derived: { status: "available", ends_at } });
    expect(next(until(at("08:20")), own)).toBe(idOf(1));
    expect(next(until(at("08:21")), own)).toBe(idOf(2));
  });
});

describe("plainNext: each rule wins over the rule below it", () => {
  it("active over overdue", () => {
    const active = mission(1, { derived: { status: "active" } });
    const overdue = mission(2, {
      kind: "main",
      derived: { status: "overdue" },
    });
    expect(plainNext(world({ missions: [overdue, active] }))?.id).toBe(idOf(1));
  });

  it("overdue over an available main", () => {
    const overdue = mission(1, {
      kind: "chore",
      derived: { status: "overdue" },
    });
    const main = mission(2, { kind: "main", derived: { status: "available" } });
    expect(plainNext(world({ missions: [main, overdue] }))?.id).toBe(idOf(1));
  });

  it("an available main over a main that starts within 2 hours", () => {
    const available = mission(1, {
      kind: "main",
      derived: { status: "available" },
    });
    const soon = mission(2, {
      kind: "main",
      derived: { status: "upcoming", starts_at: at("06:50") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [soon, available] }))?.id,
    ).toBe(idOf(1));
  });

  it("a main that starts within 2 hours over any other available", () => {
    const chore = mission(1, {
      kind: "chore",
      derived: { status: "available" },
    });
    const soon = mission(2, {
      kind: "main",
      derived: { status: "upcoming", starts_at: at("08:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [chore, soon] }))?.id,
    ).toBe(idOf(2));
  });

  it("a main more than 2 hours away gives way to an available chore", () => {
    const chore = mission(1, {
      kind: "chore",
      derived: { status: "available" },
    });
    const later = mission(2, {
      kind: "main",
      derived: { status: "upcoming", starts_at: at("09:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [later, chore] }))?.id,
    ).toBe(idOf(1));
  });

  it("a main that starts tomorrow does not count as starting soon", () => {
    const chore = mission(1, {
      kind: "chore",
      derived: { status: "available" },
    });
    const tomorrow = mission(2, {
      kind: "main",
      derived: { status: "upcoming", starts_at: "2026-12-29T06:30" },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [tomorrow, chore] }))?.id,
    ).toBe(idOf(1));
  });

  it("any other available over the next upcoming", () => {
    const chore = mission(1, {
      kind: "chore",
      derived: { status: "available" },
    });
    const next = mission(2, {
      kind: "main",
      derived: { status: "upcoming", starts_at: at("10:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [next, chore] }))?.id,
    ).toBe(idOf(1));
  });

  it("the next upcoming, when nothing else fits", () => {
    const later = mission(1, {
      derived: { status: "upcoming", starts_at: at("11:00") },
    });
    const sooner = mission(2, {
      derived: { status: "upcoming", starts_at: at("10:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [later, sooner] }))?.id,
    ).toBe(idOf(2));
  });
});

describe("plainNext: ties and order", () => {
  it("among available, the earliest end first, with no end last", () => {
    const noEnd = mission(1, {
      kind: "chore",
      derived: { status: "available", ends_at: null },
    });
    const late = mission(2, {
      kind: "chore",
      derived: { status: "available", ends_at: at("13:00") },
    });
    const early = mission(3, {
      kind: "chore",
      derived: { status: "available", ends_at: at("12:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [noEnd, late, early] }))?.id,
    ).toBe(idOf(3));
    expect(plainNext(world({ local_now: NOW, missions: [noEnd] }))?.id).toBe(
      idOf(1),
    );
  });

  it("with the same end, main before chore before exploration", () => {
    const exploration = mission(1, {
      kind: "exploration",
      derived: { status: "available", ends_at: at("12:00") },
    });
    const chore = mission(2, {
      kind: "chore",
      derived: { status: "available", ends_at: at("12:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [exploration, chore] }))?.id,
    ).toBe(idOf(2));
  });

  it("with the same kind and end, the earlier start, then the title", () => {
    const b = mission(1, {
      title: "Bravo",
      derived: { status: "upcoming", starts_at: at("10:00") },
    });
    const a = mission(2, {
      title: "Alpha",
      derived: { status: "upcoming", starts_at: at("10:00") },
    });
    const earlier = mission(3, {
      title: "Zulu",
      derived: { status: "upcoming", starts_at: at("09:00") },
    });
    expect(
      plainNext(world({ local_now: NOW, missions: [b, a, earlier] }))?.id,
    ).toBe(idOf(3));
    expect(plainNext(world({ local_now: NOW, missions: [b, a] }))?.id).toBe(
      idOf(2),
    );
  });

  it("gives null when nothing is left", () => {
    const done = mission(1, { derived: { status: "done" } });
    const dormant = mission(2, { derived: { status: "dormant" } });
    expect(plainNext(world({ missions: [done, dormant] }))).toBeNull();
  });
});

describe("plainLine", () => {
  it("gives the finished sentence for an upcoming mission", () => {
    const next = mission(1, {
      title: "Catch the ferry",
      kind: "main",
      derived: { status: "upcoming", starts_at: at("06:40") },
    });
    expect(plainLine(world({ local_now: NOW, missions: [next] }))).toBe(
      "Next: Catch the ferry, 6:40 AM",
    );
  });

  it("gives the words for now and overdue, never a key", () => {
    const now = mission(1, { title: "Gallery", derived: { status: "active" } });
    expect(plainLine(world({ missions: [now] }))).toBe("Now: Gallery");
    const late = mission(2, { title: "Post", derived: { status: "overdue" } });
    expect(plainLine(world({ missions: [late] }))).toBe("Overdue: Post");
  });

  it("says nothing is left in words", () => {
    const done = mission(1, { derived: { status: "done" } });
    expect(plainLine(world({ missions: [done] }))).toBe(
      "Nothing left today. The map is yours.",
    );
  });
});
