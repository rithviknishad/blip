import {
  missionCommands,
  missionFormSchema,
  missionFormValues,
  type MissionFormValues,
} from "@/components/MissionForm/missionFormSchema";
import { db } from "@/mocks/server";
import type { MissionRead } from "@/types/mission/mission";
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

  it("goes from once to weekly and back", () => {
    const parcel = missions.find(({ title }) => title === "Post the parcel");
    if (!parcel) throw new Error("the sample world has no parcel mission");
    const weekly = changed(parcel, { repeat: "weekly", weekdays: [5] });
    expect(weekly).toEqual([
      {
        name: "update_mission",
        args: expect.objectContaining({
          mission_id: parcel.id,
          due_on: null,
          recurrence: { type: "weekly", every: 1, days: [5] },
        }),
      },
    ]);
    const back = missionCommands(
      parsed({ ...valuesOf(parcel), repeat: "once" }),
      parcel,
    );
    expect(back).toEqual([]);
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
