import {
  closesNextDay,
  daysText,
  isAllDay,
  useHoursText,
} from "@/components/Place/hours";
import {
  placeFormSchema,
  placeFormValues,
  savePlaceArgs,
} from "@/components/Place/placeFormSchema";
import { db } from "@/mocks/server";
import type { PlaceRead } from "@/types/place/place";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("opening hours", () => {
  it("joins three or more days in a row", () => {
    expect(daysText([1, 2, 3, 4, 5], "en")).toBe("Mon–Fri");
    expect(daysText([7, 1, 2, 3], "en")).toBe("Mon–Wed, Sun");
    expect(daysText([5, 6], "en")).toBe("Fri, Sat");
  });

  it("says when a place closes on the next day", () => {
    expect(closesNextDay({ open: "18:00", close: "02:00" })).toBe(true);
    expect(closesNextDay({ open: "09:00", close: "18:00" })).toBe(false);
    expect(isAllDay({ open: "00:00", close: "00:00" })).toBe(true);

    const { result } = renderHook(() => useHoursText());
    const say = (open: string, close: string) =>
      result.current({ days: [5], open, close });
    expect(say("18:00", "02:00")).toEqual({
      days: "Fri",
      times: "6:00 PM–2:00 AM the next day",
    });
    expect(say("09:00", "18:00").times).toBe("9:00 AM–6:00 PM");
    expect(say("00:00", "00:00").times).toBe("Open all day");
  });
});

describe("the place form", () => {
  const place: PlaceRead = {
    ...db.state.places[0],
    aliases: ["the shop, by the pier", "shop"],
  };
  const submit = (changes: object = {}, from?: PlaceRead) =>
    savePlaceArgs(
      placeFormSchema.parse({ ...placeFormValues(from), ...changes }),
      from,
    );

  it("asks for a name and a position", () => {
    const { error } = placeFormSchema.safeParse(placeFormValues());
    expect(error?.issues.map(({ path }) => path[0]).sort()).toEqual([
      "name",
      "position",
    ]);
  });

  it("sends everything for a new place, with aliases as a list", () => {
    const position = { latitude: 1, longitude: 2, source: "pin" };
    expect(
      submit({ name: " Pier ", position, aliases: "jetty, , jetty, dock" }),
    ).toEqual({
      name: "Pier",
      position,
      aliases: ["jetty", "dock"],
      category: "other",
      arrival_radius_m: 100,
      opening_rules: [],
      notes: "",
    });
  });

  it("sends only what changed for a saved place", () => {
    expect(submit({}, place)).toBeNull();
    expect(submit({ notes: "Ring twice" }, place)).toEqual({
      place_id: place.id,
      name: place.name,
      notes: "Ring twice",
    });
    expect(submit({ aliases: "shop" }, place)).toMatchObject({
      aliases: ["shop"],
    });
  });
});
