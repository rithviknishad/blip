import { planFor } from "@/components/Area/useKeptAreas";
import type { AreaRead, Cell } from "@/types/area/area";
import { describe, expect, it } from "vitest";

const fileOf = (cell: Cell, day = 24) =>
  `areas/${cell.replaceAll("/", "-")}-202612${day}.pmtiles`;
const area = (cell: Cell, patch: Partial<AreaRead> = {}): AreaRead => ({
  id: cell,
  cell,
  name: "",
  state: "ready",
  error: null,
  bytes: 5_000_000,
  file: fileOf(cell),
  is_home: false,
  created_date: "",
  modified_date: "",
  ...patch,
});
const [A, B] = ["10/5/5", "10/6/5"] as const;
const here = (...files: string[]) => new Set(files);
const nothing = { drop: [], forget: [], lost: [], load: [], ask: [] };

describe("what comes to this device", () => {
  it("is a new area up to 20 MB, and a bigger one after a question", () => {
    const small = area(A, { bytes: 20_000_000 });
    expect(planFor([small], here(), {})).toEqual({
      ...nothing,
      load: [[small]],
    });
    const big = area(A, { bytes: 20_000_001 });
    expect(planFor([big], here(), {})).toEqual({ ...nothing, ask: [[big]] });
  });

  it("counts a city on two cells as one", () => {
    const both = [A, B].map((cell) =>
      area(cell, { name: "Lisbon", bytes: 12_000_000 }),
    );
    expect(planFor(both, here(), {}).ask).toEqual([both]);
    // One that is here already does not count.
    expect(planFor(both, here(fileOf(A)), { [A]: "kept" }).load).toEqual([
      [both[1]],
    ]);
  });

  it("waits until all of a city is ready", () => {
    for (const state of ["waiting", "cutting"] as const) {
      const areas = [
        area(A, { name: "Lisbon" }),
        area(B, { name: "Lisbon", state, file: null }),
      ];
      expect(planFor(areas, here(), {})).toEqual(nothing);
    }
  });

  it("is nothing that is here, was refused, or failed", () => {
    expect(planFor([area(A)], here(fileOf(A)), { [A]: "kept" })).toEqual(
      nothing,
    );
    expect(planFor([area(A)], here(), { [A]: "asked" })).toEqual(nothing);
    const failed = area(A, { state: "failed", file: null });
    expect(planFor([failed], here(), {})).toEqual(nothing);
  });
});

describe("what the browser deleted", () => {
  it("is noticed, once", () => {
    const areas = [area(A), area(B)];
    const plan = planFor(areas, here(fileOf(B)), { [A]: "kept", [B]: "kept" });
    expect(plan).toEqual({ ...nothing, lost: [areas[0]] });
    expect(
      planFor(areas, here(fileOf(B)), { [A]: "lost", [B]: "kept" }),
    ).toEqual(nothing);
  });
});

describe("an area that the server cuts again", () => {
  const again = area(A, { state: "waiting", file: null });
  const newer = area(A, { file: fileOf(A, 30), bytes: 60_000_000 });

  it("keeps its old file meanwhile, and nothing is lost", () => {
    expect(planFor([again], here(fileOf(A)), { [A]: "kept" })).toEqual(nothing);
  });

  it("comes again without a question, and then the old file goes", () => {
    expect(planFor([newer], here(fileOf(A)), { [A]: "kept" })).toEqual({
      ...nothing,
      load: [[newer]],
    });
    const both = here(fileOf(A), fileOf(A, 30));
    expect(planFor([newer], both, { [A]: "kept" })).toEqual({
      ...nothing,
      drop: [fileOf(A)],
    });
  });
});

it("takes one that was removed and unlocked again as a new one", () => {
  const again = area(A, { state: "waiting", file: null });
  for (const was of ["kept", "asked", "lost"] as const)
    expect(planFor([again], here(), { [A]: was })).toEqual({
      ...nothing,
      forget: [A],
    });
});

it("deletes an area that was removed, and what was noted about it", () => {
  expect(
    planFor([area(B)], here(fileOf(A), fileOf(B)), {
      [A]: "kept",
      [B]: "kept",
    }),
  ).toEqual({ ...nothing, drop: [fileOf(A)], forget: [A] });
});
