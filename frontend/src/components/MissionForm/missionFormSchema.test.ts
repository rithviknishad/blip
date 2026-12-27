import { CommandError } from "@/commands/types";
import {
  failuresOf,
  fieldFor,
  formChanged,
  missionCommands,
  missionFormSchema,
  missionFormValues,
  mustAskBeforeLeaving,
  undoThenShow,
  type MissionFormValues,
} from "@/components/MissionForm/missionFormSchema";
import { db } from "@/mocks/server";
import type { MissionRead } from "@/types/mission/mission";
import { HTTPError } from "@/Utils/request/types";
import { describe, expect, it } from "vitest";

const TODAY = "2026-12-28";
const missions = db.state.missions as MissionRead[];

/** The form's values as a user would leave them, parsed or not. */
const valuesOf = (mission?: MissionRead) => missionFormValues(mission, TODAY);
const parsed = (values: MissionFormValues) => {
  const result = missionFormSchema.safeParse(values);
  if (!result.success) throw result.error;
  return result.data;
};
const changed = (mission: MissionRead, change: Partial<MissionFormValues>) =>
  missionCommands(parsed({ ...valuesOf(mission), ...change }), mission);

describe("the mission form, values and back", () => {
  it.each(missions.map((mission) => [mission.title, mission]))(
    "%s gives no command when nothing is changed",
    (_title, mission) => {
      expect(
        missionCommands(
          parsed(valuesOf(mission as MissionRead)),
          mission as MissionRead,
        ),
      ).toEqual([]);
    },
  );

  it("sends a new mission as one create_mission", () => {
    const values = { ...valuesOf(), title: "Water the plants" };
    const [command] = missionCommands(parsed(values));
    expect(command).toEqual({
      name: "create_mission",
      args: expect.objectContaining({
        title: "Water the plants",
        kind: "chore",
        starts_on: TODAY,
        recurrence: { type: "once" },
        place_id: null,
        due_on: null,
        ends_on: null,
      }),
    });
  });

  it("changes one field with one update_mission", () => {
    const [ferry] = missions;
    const commands = changed(ferry, { title: "Catch the early ferry" });
    expect(commands).toEqual([
      {
        name: "update_mission",
        args: { mission_id: ferry.id, title: "Catch the early ferry" },
      },
    ]);
  });

  it("changes one roster day with one set_days for that date", () => {
    const ferry = missions[0];
    const commands = changed(ferry, {
      days: {
        "2026-12-28": { on: true, window_start: "06:40", window_end: "08:00" },
      },
    });
    expect(commands).toEqual([
      {
        name: "set_days",
        args: {
          mission_id: ferry.id,
          days: [
            {
              date: "2026-12-28",
              window_start: "06:40",
              window_end: "08:00",
              cancelled: false,
            },
          ],
        },
      },
    ]);
  });

  it("switches a day with a turn off as cancelled", () => {
    const ferry = missions[0];
    const commands = changed(ferry, {
      days: {
        "2026-12-28": { on: false, window_start: "", window_end: "" },
      },
    });
    expect(commands).toEqual([
      {
        name: "set_days",
        args: {
          mission_id: ferry.id,
          days: [
            {
              date: "2026-12-28",
              window_start: null,
              window_end: null,
              cancelled: true,
            },
          ],
        },
      },
    ]);
  });

  it("leaves out a day that was touched and put back", () => {
    const ferry = missions[0];
    expect(
      changed(ferry, {
        days: {
          "2026-12-28": {
            on: true,
            window_start: "06:40",
            window_end: "07:10",
          },
        },
      }),
    ).toEqual([]);
  });

  it("goes from weekly to daily and back to weekly, with no command", () => {
    const market = missions.find(
      ({ title }) => title === "Open the market stall",
    );
    if (!market || market.recurrence.type !== "weekly")
      throw new Error("the sample world has no weekly market mission");
    expect(changed(market, { repeat: "daily" })).toEqual([
      {
        name: "update_mission",
        args: expect.objectContaining({
          mission_id: market.id,
          recurrence: { type: "daily", every: 1 },
        }),
      },
    ]);
    expect(
      missionCommands(
        parsed({ ...valuesOf(market), repeat: "weekly" }),
        market,
      ),
    ).toEqual([]);
  });

  it("goes from once to weekly with due_on cleared", () => {
    const parcel = missions.find(({ title }) => title === "Post the parcel");
    if (!parcel) throw new Error("the sample world has no parcel mission");
    expect(changed(parcel, { repeat: "weekly", weekdays: [5] })).toEqual([
      {
        name: "update_mission",
        args: expect.objectContaining({
          mission_id: parcel.id,
          due_on: null,
          recurrence: { type: "weekly", every: 1, days: [5] },
        }),
      },
    ]);
  });

  // 5. The form compares with the mission as it was when it opened.
  it("compares with the mission at open, and sends only what changed", () => {
    const opened = missions[0];
    const initial = missionFormValues(opened, TODAY);
    expect(formChanged(initial, initial, opened)).toBe(false);
    expect(missionCommands(initial, opened)).toEqual([]);
    expect(
      missionCommands({ ...initial, notes: "Bring the lead" }, opened),
    ).toEqual([
      {
        name: "update_mission",
        args: { mission_id: opened.id, notes: "Bring the lead" },
      },
    ]);
  });

  // 6. Days go only with a roster, and only the dates the roster showed.
  it("sends no days for a new mission that is no longer a roster", () => {
    const base = { ...valuesOf(), title: "Walk the dog" };
    const days = {
      "2026-12-28": { on: true, window_start: "06:30", window_end: "07:00" },
    };
    const roster = missionCommands(parsed({ ...base, repeat: "roster", days }));
    expect(roster[0]).toEqual({
      name: "create_mission",
      args: expect.objectContaining({
        days: [expect.objectContaining({ date: "2026-12-28" })],
      }),
    });
    const weekly = missionCommands(parsed({ ...base, repeat: "weekly", days }));
    expect(weekly[0]?.args).not.toHaveProperty("days");
  });

  it("sends no days for a saved mission once its repeat is no longer roster", () => {
    const ferry = missions[0];
    const days = {
      "2026-12-28": { on: true, window_start: "06:40", window_end: "08:00" },
    };
    expect(
      missionCommands(
        parsed({ ...valuesOf(ferry), repeat: "daily", every: 1, days }),
        ferry,
      ).filter(({ name }) => name === "set_days"),
    ).toEqual([]);
  });

  // 7. The same rule decides the in-app blocker and the reload prompt.
  it("asks before leaving only when there are unsaved changes", () => {
    expect(mustAskBeforeLeaving({ changed: true, saved: false })).toBe(true);
    expect(mustAskBeforeLeaving({ changed: false, saved: false })).toBe(false);
    expect(mustAskBeforeLeaving({ changed: true, saved: true })).toBe(false);
  });

  // 8. More than 62 dates is a message in the form's own words.
  it("translates a failure about too many dates", () => {
    const error = new CommandError("invalid", {
      fields: [{ path: "days", message: "mission:validation.days_many" }],
    });
    expect(failuresOf(error, [], (key) => `T(${key})`)).toEqual([
      { field: "root", message: "T(mission:validation.days_many)" },
    ]);
  });

  // 9. A batch that wrote part of itself is taken back before the error shows.
  it("takes the batch back before it shows the error", async () => {
    const order: string[] = [];
    await undoThenShow(
      async () => {
        order.push("undo");
      },
      () => order.push("show"),
    );
    expect(order).toEqual(["undo", "show"]);
  });

  // 10. Values, not touches: a day switched on and off again is no change.
  it("ignores a day that was switched on and off again on a new form", () => {
    const initial = missionFormValues(undefined, TODAY);
    const touched = {
      ...initial,
      days: { "2026-12-28": { on: false, window_start: "", window_end: "" } },
    };
    expect(formChanged(touched, initial)).toBe(false);
    expect(formChanged({ ...initial, title: "Walk" }, initial)).toBe(true);
  });

  // A server error on a field, and a 409 cycle.
  it("puts a server error under its field", () => {
    const error = new CommandError("server", {
      detail: "Too long.",
      fields: [{ path: "recurrence.every", message: "Use 1 to 52." }],
    });
    expect(failuresOf(error, [], (key) => key)).toEqual([
      { field: "every", message: "Use 1 to 52." },
    ]);
  });

  it("puts a 409 cycle under the field of the missions", () => {
    const error = new CommandError("server", {
      detail: "These would wait for each other.",
      cause: new HTTPError(409, [
        { type: "cycle", msg: "These would wait for each other." },
      ]),
    });
    expect(
      failuresOf(
        error,
        [{ id: "a", title: "Catch the ferry" }],
        (key, options) => `${key} ${options?.title ?? ""}`,
      ),
    ).toEqual([
      { field: "after", message: "mission:error_cycle Catch the ferry" },
    ]);
    expect(failuresOf(error, [], (key) => key)).toEqual([
      { field: "after", message: "These would wait for each other." },
    ]);
  });

  it("allows a window that ends before it starts", () => {
    const values = { ...valuesOf(), title: "Night market run" };
    values.window_start = "22:00";
    values.window_end = "01:00";
    expect(missionFormSchema.safeParse(values).success).toBe(true);
  });

  it("does not allow a due date before the start", () => {
    const values = { ...valuesOf(), title: "Post the parcel" };
    values.starts_on = "2026-12-28";
    values.due_on = "2026-12-26";
    const result = missionFormSchema.safeParse(values);
    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ["due_on"],
        message: "mission:validation.due_on_early",
      }),
    ]);
  });

  it("asks for a title", () => {
    const result = missionFormSchema.safeParse(valuesOf());
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ["title"],
        message: "mission:validation.title_required",
      }),
    ]);
  });
});

describe("a mission of a chapter", () => {
  const [parcel] = missions.filter(({ title }) => title === "Post the parcel");
  const trip = { id: "a0000000-0000-4000-8000-000000000001" };

  it("begins with it, or today when that has begun", () => {
    const start = (starts_on: string) =>
      missionFormValues(undefined, "2026-12-28", { ...trip, starts_on });
    expect(start("2027-01-08")).toMatchObject({
      chapter: trip.id,
      optional: false,
      starts_on: "2027-01-08",
    });
    expect(start("2026-12-20").starts_on).toBe("2026-12-28");
  });

  it("sends its chapter, and optional only with one", () => {
    const values = { chapter: trip.id, optional: true, checklist: ["Tea"] };
    expect(changed(parcel, values)).toEqual([
      {
        name: "update_mission",
        args: {
          mission_id: parcel.id,
          chapter_id: trip.id,
          optional: true,
          checklist: ["Tea"],
        },
      },
    ]);
    expect(changed(parcel, { optional: true })).toEqual([]);
  });

  it("opens one that was saved before there were chapters and lists", () => {
    const { chapter: _c, optional: _o, checklist: _l, ...old } = parcel;
    expect(changed(old as MissionRead, {})).toEqual([]);
  });

  it("shows the server's word about it at the right field", () => {
    expect(fieldFor(["chapter_id"])).toBe("chapter");
    expect(fieldFor(["checklist", "3", "text"])).toBe("checklist");
  });
});
