import { deriveWorld } from "@/engine";
import { isOpenAt, nextOpening, occursOn, windowOn } from "@/engine/occurrence";
import { localDateTime } from "@/engine/time";
import type {
  DerivedStatus,
  EngineEvent,
  EngineMission,
  EnginePlace,
} from "@/engine/types";
import cases from "@contracts/engine-cases.json";
import world from "@contracts/sample-world.json";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Key = string;

interface RawMission {
  key: Key;
  id: string;
  title: string;
  kind: EngineMission["kind"];
  place: Key | null;
  starts_on: string;
  ends_on: string | null;
  due_on: string | null;
  window_start: string | null;
  window_end: string | null;
  recurrence: EngineMission["recurrence"];
  overrides: EngineMission["overrides"];
  after: Key[];
}

interface RawPlace {
  key: Key;
  id: string;
  opening_rules: EnginePlace["opening_rules"];
}

interface RawEvent {
  id: string;
  mission: Key;
  verb: EngineEvent["verb"];
  occurrence_date: string | null;
  occurred_at: string;
  reverts: string | null;
}

interface Case {
  id: number;
  rule: string;
  title: string;
  mission: Key;
  now: string;
  timezone: string;
  events: RawEvent[];
  mission_patches: Record<Key, Partial<Omit<RawMission, "key" | "id">>>;
  place_patches: Record<Key, Partial<Omit<RawPlace, "key" | "id">>>;
  expect: Omit<DerivedStatus, "waiting_for"> & { waiting_for: Key[] };
}

const rawMissions = world.missions as unknown as RawMission[];
const rawPlaces = world.places as unknown as RawPlace[];
const missionId = (key: Key) => {
  const found = rawMissions.find((m) => m.key === key);
  if (!found) throw new Error(`no mission ${key}`);
  return found.id;
};
const placeId = (key: Key) => {
  const found = rawPlaces.find((p) => p.key === key);
  if (!found) throw new Error(`no place ${key}`);
  return found.id;
};

/** The sample world with one case's patches applied, in the IDs the engine uses. */
function buildCase(c: Case) {
  const missions: EngineMission[] = rawMissions.map((raw) => {
    const m = { ...raw, ...c.mission_patches[raw.key] };
    return {
      id: raw.id,
      title: m.title,
      kind: m.kind,
      place: m.place === null ? null : placeId(m.place),
      starts_on: m.starts_on,
      ends_on: m.ends_on,
      due_on: m.due_on,
      window_start: m.window_start,
      window_end: m.window_end,
      recurrence: m.recurrence,
      overrides: m.overrides,
      after: m.after.map(missionId),
    };
  });
  const places: EnginePlace[] = rawPlaces.map((raw) => ({
    id: raw.id,
    opening_rules: c.place_patches[raw.key]?.opening_rules ?? raw.opening_rules,
  }));
  const events: EngineEvent[] = c.events.map((e) => ({
    id: e.id,
    verb: e.verb,
    mission: missionId(e.mission),
    occurrence_date: e.occurrence_date,
    occurred_at: e.occurred_at,
    reverts: e.reverts,
  }));
  return { missions, places, events };
}

/** Puts the waiting missions' keys back, so the result reads like the cases. */
function toKeys(status: DerivedStatus, keyOf: Map<string, Key>): DerivedStatus {
  return {
    ...status,
    waiting_for: status.waiting_for.map((id) => keyOf.get(id) ?? id),
  };
}

const keyOf = new Map(rawMissions.map((m) => [m.id, m.key]));
const allCases = cases.cases as unknown as Case[];

describe("engine cases", () => {
  it("has the 74 cases of the contract", () => {
    expect(allCases).toHaveLength(74);
  });

  it.each(allCases)("$rule: $title", (c) => {
    const { missions, places, events } = buildCase(c);
    const derived = deriveWorld({
      missions,
      places,
      events,
      now: c.now,
      timezone: c.timezone,
    });
    const result = derived[missionId(c.mission)];
    expect(result).toBeDefined();
    expect(toKeys(result, keyOf)).toEqual(c.expect);
  });
});

describe("deriveWorld", () => {
  it("gives the same result for missions and events in any order", () => {
    const seeded = (seed: number) => () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const shuffle = <T>(items: readonly T[], random: () => number): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    const random = seeded(7);
    for (const c of allCases) {
      const { missions, places, events } = buildCase(c);
      const input = { now: c.now, timezone: c.timezone };
      const expected = deriveWorld({ ...input, missions, places, events });
      const shuffled = deriveWorld({
        ...input,
        missions: shuffle(missions, random),
        places: shuffle(places, random),
        events: shuffle(events, random),
      });
      expect(shuffled, c.title).toEqual(expected);
    }
  });

  it("ends when two missions wait for each other, and leaves out the closing link", () => {
    const base = buildCase(allCases[0]);
    const [a, b] = [base.missions[0], base.missions[1]];
    const missions: EngineMission[] = [
      {
        ...a,
        id: "aaa",
        after: ["bbb"],
        recurrence: { type: "daily", every: 1 },
      },
      {
        ...b,
        id: "bbb",
        after: ["aaa"],
        recurrence: { type: "daily", every: 1 },
      },
    ];
    const result = deriveWorld({
      missions,
      places: [],
      events: [],
      now: "2026-12-28T09:00:00+05:30",
      timezone: "Asia/Kolkata",
    });
    expect(Object.keys(result).sort()).toEqual(["aaa", "bbb"]);
    expect(result.bbb.waiting_for).toEqual([]);
    expect(result.aaa.waiting_for.every((id) => id === "bbb")).toBe(true);
  });
});

describe("occurrence helpers", () => {
  it("reads the local clock of an instant in a timezone", () => {
    expect(localDateTime("2026-12-27T20:00:00Z", "Asia/Kolkata")).toBe(
      "2026-12-28T01:30",
    );
    expect(localDateTime("2026-12-27T20:00:00Z", "America/New_York")).toBe(
      "2026-12-27T15:00",
    );
  });

  it("gives no window end to a window without one", () => {
    const mission = buildCase(allCases[0]).missions[0];
    expect(
      windowOn({ ...mission, window_end: null }, "2027-06-01").ends_at,
    ).toBe(null);
  });

  it("reports an always-open place and a place without rules as open", () => {
    expect(isOpenAt(null, "2026-12-28T03:00")).toBe(true);
    expect(isOpenAt({ id: "x", opening_rules: [] }, "2026-12-28T03:00")).toBe(
      true,
    );
  });

  it("finds the next opening after a closed moment", () => {
    const place: EnginePlace = {
      id: "x",
      opening_rules: [{ days: [2], open: "10:00", close: "18:00" }],
    };
    expect(nextOpening(place, "2026-12-28T11:00")).toBe("2026-12-29T10:00");
    expect(nextOpening(place, "2026-12-29T19:00")).toBe("2027-01-05T10:00");
    expect(nextOpening(place, "2027-01-05T19:00")).toBe("2027-01-12T10:00");
    expect(
      nextOpening({ id: "x", opening_rules: [] }, "2026-12-28T09:00"),
    ).toBe(null);
  });

  it("knows the days of the sample pattern", () => {
    const plants = buildCase(allCases[59]).missions.find(
      (m) => m.id === missionId("plants"),
    );
    expect(plants).toBeDefined();
    expect(occursOn(plants as EngineMission, "2026-12-26")).toBe(true);
    expect(occursOn(plants as EngineMission, "2026-12-27")).toBe(false);
  });
});

describe("purity of the engine", () => {
  it("never reads the clock and imports no UI code", () => {
    const dir = join(import.meta.dirname);
    const files = readdirSync(dir).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "types.ts",
    );
    for (const file of files) {
      const text = readFileSync(join(dir, file), "utf8");
      expect(text, file).not.toMatch(/Date\.now\(\)|new Date\(\)/);
      expect(text, file).not.toMatch(/from ["'](react|jotai)|@\/Utils/);
    }
  });
});
