import type { Brief, DirectorReply } from "@/ai/types";
import { addDays } from "@/engine/time";
import { cellsWithin } from "@/map/areas";
import { withTicks, type CommandInfo, type MockDb } from "@/mocks/db";
import { bodies } from "@/mocks/schemas";
import type { AreaRead, Cell } from "@/types/area/area";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { ChecklistItem } from "@/types/checklist";
import type { EventRead, EventSource } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import type { TokenRead } from "@/types/token/token";
import type { ApiErrorItem } from "@/Utils/request/types";
import { http, HttpResponse, type HttpHandler } from "msw";
import type { z } from "zod";

class ApiError extends Error {
  readonly status: number;
  readonly errors: ApiErrorItem[];
  constructor(status: number, type: string, msg: string, loc?: string[]) {
    super(msg);
    this.status = status;
    this.errors = [{ type, msg, ...(loc && { loc }) }];
  }
}
const invalid = (msg: string, ...loc: string[]) =>
  new ApiError(400, "validation_error", msg, loc.length ? loc : undefined);
const notFound = () =>
  new ApiError(404, "object_not_found", "There is no such object.");
const notSignedIn = () =>
  new ApiError(401, "not_authenticated", "Sign in first.");

/** The password that the mock server refuses. Any other one works. */
export const WRONG_PASSWORD = "wrong-password";
const ACCESS_MS = 15 * 60_000;
const STATUS_WINDOW_MS = 40 * 24 * 60 * 60_000;

/** Tokens hold only their expiry, so they still work after a reload. */
const newTokens = () => ({
  access: `mock-access.${Date.now() + ACCESS_MS}.${crypto.randomUUID()}`,
  refresh: `mock-refresh.${crypto.randomUUID()}`,
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SOURCES = ["form", "text", "voice", "suggestion", "map", "gps", "agent"];

/** Half a second of silence, as a WAV file. */
function silence() {
  const samples = 4000;
  const view = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  new Uint8Array(view.buffer, 44).fill(128);
  return view.buffer;
}

/**
 * The next answer a test has queued, under `key` in sessionStorage, as a JSON
 * list of `{ status, body }`. It is taken off the list. Without the key, or
 * with an empty list, the canned answer is used.
 */
function nextQueued(key: string): { status: number; body: unknown } | null {
  if (typeof sessionStorage === "undefined") return null;
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  const [first, ...rest] = JSON.parse(raw) as {
    status: number;
    body: unknown;
  }[];
  sessionStorage.setItem(key, JSON.stringify(rest));
  return first ?? null;
}

const isHeld = () =>
  typeof sessionStorage !== "undefined" &&
  sessionStorage.getItem("blip.mock.hold") !== null;

export function createHandlers(db: MockDb): HttpHandler[] {
  /** What `for_status` keeps: recent events, and all of missions that happen once. */
  const countsNow = ({ occurred_at, mission }: EventRead) =>
    Date.now() - Date.parse(occurred_at) <= STATUS_WINDOW_MS ||
    db.state.missions.some(
      ({ id, recurrence }) => id === mission && recurrence.type === "once",
    );

  /** One that is there is given as it is, and one that failed is tried again. */
  function askForArea(cell: Cell, name: string) {
    const now = new Date().toISOString();
    const old = db.state.areas.find((area) => area.cell === cell);
    if (old) {
      if (old.state === "failed")
        Object.assign(old, {
          state: "waiting",
          error: null,
          modified_date: now,
        });
      return old;
    }
    const area: AreaRead = {
      id: crypto.randomUUID(),
      cell,
      name,
      state: "waiting",
      error: null,
      bytes: 0,
      file: null,
      is_home: false,
      created_date: now,
      modified_date: now,
    };
    db.state.areas.push(area);
    return area;
  }

  interface Call {
    request: Request;
    url: URL;
    id: string;
  }
  type Answer = { status?: number; body: unknown } | Response;

  function route(
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    answer: (call: Call) => Answer | Promise<Answer>,
    { open = false } = {},
  ) {
    return http[method](`*/api/v1/${path}`, async ({ request, params }) => {
      try {
        if (!open) {
          const token = /^Bearer mock-access\.(\d+)\./.exec(
            request.headers.get("Authorization") ?? "",
          );
          if (!token || Number(token[1]) < Date.now()) throw notSignedIn();
        }
        const result = await answer({
          request,
          url: new URL(request.url),
          id: String(params.id),
        });
        if (result instanceof Response) return result;
        const { status = 200, body } = result;
        return status === 204
          ? new HttpResponse(null, { status })
          : HttpResponse.json(body as Record<string, unknown>, { status });
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        return HttpResponse.json(
          { errors: error.errors },
          { status: error.status },
        );
      }
    });
  }

  async function read<Schema extends z.ZodType>(
    request: Request,
    schema: Schema,
  ): Promise<z.output<Schema>> {
    const text = await request.text();
    const result = schema.safeParse(text ? JSON.parse(text) : {});
    if (result.success) return result.data;
    const [issue] = result.error.issues;
    const unknown = issue.code === "unrecognized_keys" ? issue.keys : [];
    throw invalid(issue.message, ...issue.path.map(String), ...unknown);
  }

  function commandInfo({ headers }: Request): CommandInfo {
    const command_id = headers.get("Blip-Command-Id") ?? "";
    const batch_id = headers.get("Blip-Batch-Id");
    const source = headers.get("Blip-Source") ?? "form";
    if (!UUID.test(command_id))
      throw invalid("The Blip-Command-Id header is required.");
    if (batch_id !== null && !UUID.test(batch_id))
      throw invalid("The Blip-Batch-Id header is not valid.");
    if (!SOURCES.includes(source))
      throw invalid("The Blip-Source header is not valid.");
    return {
      command_id,
      batch_id,
      source: source as EventSource,
      occurred_at: headers.get("Blip-Occurred-At") ?? new Date().toISOString(),
    };
  }

  /** A write: it happens once per command ID and is all or nothing. */
  function command(
    method: "post" | "patch" | "delete",
    path: string,
    action: (
      call: Call,
      info: CommandInfo,
    ) => Promise<{ status?: number; body: unknown }>,
  ) {
    return route(method, path, async (call) => {
      const info = commandInfo(call.request);
      const first = db.state.events.find(
        ({ event }) => event.command_id === info.command_id,
      );
      if (first) return first.response;
      const saved = structuredClone(db.state);
      try {
        const { status = 200, body } = await action(call, info);
        const stored = db.state.events.find(
          ({ event }) => event.command_id === info.command_id,
        );
        if (stored) stored.response = structuredClone({ status, body });
        return { status, body };
      } catch (error) {
        db.reset(saved);
        throw error;
      }
    });
  }

  function list<Item>({ url }: Call, items: Item[]) {
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const newestFirst = items.toReversed();
    return {
      body: {
        count: items.length,
        results: newestFirst.slice(offset, offset + limit),
      },
    };
  }

  function find<Kind extends "places" | "missions" | "chapters">(
    kind: Kind,
    id: string,
  ) {
    const rows: { id: string }[] = db.state[kind];
    const row = rows.find((item) => item.id === id);
    if (!row) throw notFound();
    return row as (typeof db.state)[Kind][number];
  }

  const alertSettings = () => ({
    body: {
      ...db.state.alertSettings,
      devices: db.state.subscriptions.length,
    },
  });
  const now = () => new Date().toISOString();
  const stamps = () => ({ created_date: now(), modified_date: now() });
  const newId = (kind: "places" | "missions" | "chapters", id?: string) => {
    if (id && db.state[kind].some((row) => row.id === id))
      throw invalid("This id is already used.", "id");
    return id ?? crypto.randomUUID();
  };

  function checkMission(mission: MissionRead) {
    const { state } = db;
    const { starts_on, due_on, ends_on } = mission;
    const once = mission.recurrence.type === "once";
    if (mission.place && !state.places.some(({ id }) => id === mission.place))
      throw invalid("There is no such place.", "place");
    if (
      mission.chapter &&
      !state.chapters.some(({ id }) => id === mission.chapter)
    )
      throw invalid("There is no such chapter.", "chapter");
    if (once && ends_on)
      throw invalid("Only a repeating mission has a last day.", "ends_on");
    if (!once && due_on)
      throw invalid(
        "Only a mission that happens once has a due date.",
        "due_on",
      );
    if (due_on && due_on < starts_on)
      throw invalid("The due date is before the start date.", "due_on");
    if (ends_on && ends_on < starts_on)
      throw invalid("The last day is before the start date.", "ends_on");

    // Everything that this mission waits for, directly or through others.
    const queue = [...mission.after];
    const seen = new Set<string>();
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (id === mission.id)
        throw new ApiError(
          409,
          "cycle",
          "These missions would wait for each other.",
          ["after"],
        );
      if (seen.has(id)) continue;
      seen.add(id);
      const next = state.missions.find((item) => item.id === id);
      if (!next) throw invalid("There is no such mission.", "after");
      queue.push(...next.after);
    }
  }

  function checkChapter({ starts_on, ends_on }: ChapterRead) {
    if (ends_on && ends_on < starts_on)
      throw invalid("The last day is before the first day.", "ends_on");
  }

  const tickItems = (
    old: readonly ChecklistItem[],
    { items, ticked_for }: z.output<typeof bodies.tick>,
  ) => {
    if (!items.every((id) => old.some((item) => item.id === id)))
      throw invalid("There is no such item.", "items");
    return old.map((item) =>
      items.includes(item.id) ? { ...item, ticked_for } : item,
    );
  };

  function moved(mission: MissionRead, days: number): MissionRead {
    const move = <Day extends string | null>(date: Day) =>
      (date && addDays(date, days)) as Day;
    return {
      ...mission,
      starts_on: move(mission.starts_on),
      ends_on: move(mission.ends_on),
      due_on: move(mission.due_on),
      overrides: mission.overrides.map((day) => ({
        ...day,
        date: move(day.date),
      })),
      modified_date: now(),
    };
  }

  return [
    /* Auth and user */
    route(
      "post",
      "auth/login/",
      async ({ request }) => {
        const { username, password } = await read(request, bodies.login);
        if (!username || !password || password === WRONG_PASSWORD)
          throw new ApiError(
            401,
            "not_authenticated",
            "Wrong username or password.",
          );
        return { body: newTokens() };
      },
      { open: true },
    ),
    route(
      "post",
      "auth/token/refresh/",
      async ({ request }) => {
        const { refresh } = await read(request, bodies.refresh);
        if (!refresh.startsWith("mock-refresh.")) throw notSignedIn();
        return { body: newTokens() };
      },
      { open: true },
    ),
    route("post", "auth/logout/", () => ({ status: 204, body: null })),
    route("get", "user/me/", () => ({ body: db.state.user })),
    route("patch", "user/me/", async ({ request }) => {
      Object.assign(db.state.user, await read(request, bodies.userUpdate));
      return { body: db.state.user };
    }),

    /* Areas. Each look at the list takes one that is on its way a step further,
       to the next failure that a test has queued or else to the end. While a test
       has "blip.mock.hold", they all stay where they are. */
    route("get", "area/", (call) => {
      const answer = list(call, structuredClone(db.state.areas));
      if (isHeld()) return answer;
      for (const area of db.state.areas) {
        if (area.state === "waiting") area.state = "cutting";
        else if (area.state === "cutting") {
          const failure = nextQueued("blip.mock.area");
          if (failure) {
            Object.assign(area, failure.body);
            continue;
          }
          const file = `areas/${area.cell.replaceAll("/", "-")}-20261224.pmtiles`;
          Object.assign(area, { state: "ready", bytes: 6_075_293, file });
        }
      }
      return answer;
    }),
    route("post", "area/", async ({ request }) => {
      const { cell, name } = await read(request, bodies.area);
      return { body: askForArea(cell as Cell, name) };
    }),
    route("post", "area/by_name/", async ({ request }) => {
      const { name } = await read(request, bodies.areaByName);
      // The mock server has no public map, only the places of the sample world.
      const words = name.split(",")[0]!.toLowerCase();
      const found = db.state.places.find((place) =>
        place.name.toLowerCase().includes(words),
      );
      if (!found) throw notFound();
      for (const cell of cellsWithin(found, 12_000).slice(0, 4))
        askForArea(cell, found.name);
      return { body: { name: found.name, address: "Old town" } };
    }),
    route("patch", "area/:id/", async ({ request, id }) => {
      const area = db.state.areas.find((item) => item.id === id);
      if (!area) throw notFound();
      Object.assign(area, await read(request, bodies.areaUpdate));
      return { body: area };
    }),
    route("delete", "area/:id/", ({ id }) => {
      const area = db.state.areas.find((item) => item.id === id);
      if (!area) throw notFound();
      if (area.is_home) throw invalid("Choose another home area first.");
      db.state.areas = db.state.areas.filter((item) => item !== area);
      return { status: 204, body: null };
    }),

    /* Alerts. This server sends nothing: a test delivers a message itself. */
    route("get", "alert/settings/", alertSettings),
    route("patch", "alert/settings/", async ({ request }) => {
      const change = await read(request, bodies.alertSettings);
      Object.assign(db.state.alertSettings, change);
      return alertSettings();
    }),
    route("put", "alert/plan/", async ({ request }) => {
      const plan = await read(request, bodies.alertPlan);
      const there = new Set(db.state.missions.map(({ id }) => id));
      db.state.alertPlan = plan.filter(({ mission_id }) =>
        there.has(mission_id),
      );
      return alertSettings();
    }),
    route("post", "alert/subscription/", async ({ request }) => {
      const { endpoint } = await read(request, bodies.subscription);
      const { subscriptions } = db.state;
      let row = subscriptions.find((item) => item.endpoint === endpoint);
      if (!row) {
        row = { id: crypto.randomUUID(), endpoint };
        subscriptions.push(row);
      }
      return { body: { id: row.id, created_date: now() } };
    }),
    route("delete", "alert/subscription/:id/", ({ id }) => {
      const { subscriptions } = db.state;
      const left = subscriptions.filter((item) => item.id !== id);
      if (left.length === subscriptions.length) throw notFound();
      db.state.subscriptions = left;
      return { status: 204, body: null };
    }),
    route("post", "alert/subscription/:id/test/", async ({ request, id }) => {
      const { mission_id } = await read(request, bodies.alertTest);
      if (!db.state.subscriptions.some((item) => item.id === id))
        throw notFound();
      db.state.alertTests.push(mission_id);
      return { status: 204, body: null };
    }),

    /* Keys for agents */
    route("get", "user/token/", (call) => list(call, db.state.tokens)),
    route("post", "user/token/", async ({ request }) => {
      const { name, read_only } = await read(request, bodies.token);
      const token: TokenRead = {
        id: crypto.randomUUID(),
        name,
        prefix: "blip_mock1234",
        read_only,
        last_used_at: null,
        created_date: new Date().toISOString(),
      };
      db.state.tokens.push(token);
      return { body: { ...token, token: `${token.prefix}_only-shown-once` } };
    }),
    route("delete", "user/token/:id/", ({ id }) => {
      if (!db.state.tokens.some((token) => token.id === id)) throw notFound();
      db.state.tokens = db.state.tokens.filter((token) => token.id !== id);
      return { status: 204, body: null };
    }),

    /* Places */
    route("get", "place/search_external/", ({ url }) => {
      const words = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      if (!words) throw invalid("Say what to look for.", "q");
      const near = url.searchParams.get("near");
      if (near && !/^-?\d+(\.\d)?,-?\d+(\.\d)?$/.test(near))
        throw invalid("Round near to one decimal.", "near");
      const results = db.state.places
        .filter((place) => place.name.toLowerCase().includes(words))
        .slice(0, 8)
        .map(({ id, name, latitude, longitude, category }) => ({
          name,
          address: "Old town",
          latitude,
          longitude,
          category,
          osm_id: `node/${Number.parseInt(id.slice(-6), 16)}`,
        }));
      return { body: { results } };
    }),
    route("get", "place/", (call) => list(call, db.state.places)),
    route("get", "place/:id/", ({ id }) => ({ body: find("places", id) })),
    command("post", "place/", async ({ request }, info) => {
      const { id, ...fields } = await read(request, bodies.placeCreate);
      const place = {
        ...fields,
        id: newId("places", id),
        ...stamps(),
      } as PlaceRead;
      db.put("places", place);
      db.addEvent(info, "created", { place: place.id }, { place: null });
      return { body: place };
    }),
    command("patch", "place/:id/", async ({ id, request }, info) => {
      const before = find("places", id);
      const changes = await read(request, bodies.placeUpdate);
      const place = {
        ...before,
        ...changes,
        modified_date: now(),
      } as PlaceRead;
      db.put("places", place);
      db.addEvent(info, "updated", { place: id }, { place: before });
      return { body: place };
    }),
    command("delete", "place/:id/", async ({ id }, info) => {
      const place = find("places", id);
      const unlinked = db.unlinkPlace(id);
      db.remove("places", id);
      db.addEvent(info, "deleted", { place: id }, { place, unlinked });
      return { status: 204, body: null };
    }),

    /* Missions */
    route("get", "mission/", (call) => list(call, db.state.missions)),
    route("get", "mission/:id/", ({ id }) => ({ body: find("missions", id) })),
    command("post", "mission/", async ({ request }, info) => {
      const { id, ...fields } = await read(request, bodies.missionCreate);
      const mission = {
        ...fields,
        id: newId("missions", id),
        overrides: [],
        checklist: withTicks(fields.checklist),
        ...stamps(),
      } as MissionRead;
      checkMission(mission);
      db.put("missions", mission);
      db.addEvent(info, "created", { mission: mission.id }, { mission: null });
      return { body: mission };
    }),
    command("patch", "mission/:id/", async ({ id, request }, info) => {
      const before = find("missions", id);
      const changes = await read(request, bodies.missionUpdate);
      const mission = {
        ...before,
        ...changes,
        // A mission that happens once has no times for single days.
        ...(changes.recurrence?.type === "once" && { overrides: [] }),
        ...(changes.checklist && {
          checklist: withTicks(changes.checklist, before.checklist),
        }),
        modified_date: now(),
      } as MissionRead;
      checkMission(mission);
      db.put("missions", mission);
      db.addEvent(info, "updated", { mission: id }, { mission: before });
      return { body: mission };
    }),
    command("delete", "mission/:id/", async ({ id }, info) => {
      const mission = find("missions", id);
      db.remove("missions", id);
      db.addEvent(info, "deleted", { mission: id }, { mission });
      return { status: 204, body: null };
    }),
    command("post", "mission/:id/set_days/", async ({ id, request }, info) => {
      const before = find("missions", id);
      const { days } = await read(request, bodies.setDays);
      if (before.recurrence.type === "once")
        throw invalid("Only a repeating mission has times for single days.");
      const sent = new Set(days.map(({ date }) => date));
      const overrides = [
        ...before.overrides.filter(({ date }) => !sent.has(date)),
        ...days,
      ].sort((a, b) => a.date.localeCompare(b.date));
      const mission = { ...before, overrides, modified_date: now() };
      db.put("missions", mission);
      db.addEvent(info, "updated", { mission: id }, { mission: before });
      return { body: mission };
    }),
    command("post", "mission/:id/tick/", async ({ id, request }, info) => {
      const before = find("missions", id);
      const checklist = tickItems(
        before.checklist,
        await read(request, bodies.tick),
      );
      const mission = { ...before, checklist, modified_date: now() };
      db.put("missions", mission);
      db.addEvent(info, "updated", { mission: id }, { mission: before });
      return { body: mission };
    }),
    command("post", "mission/:id/record/", async ({ id, request }, info) => {
      find("missions", id);
      const { verb, occurrence_date } = await read(request, bodies.record);
      const { event } = db.addEvent(info, verb, {
        mission: id,
        occurrence_date,
      });
      return { body: event };
    }),

    /* Chapters */
    route("get", "chapter/", (call) => list(call, db.state.chapters)),
    route("get", "chapter/:id/", ({ id }) => ({ body: find("chapters", id) })),
    command("post", "chapter/", async ({ request }, info) => {
      const { id, ...fields } = await read(request, bodies.chapterCreate);
      const chapter: ChapterRead = {
        ...fields,
        id: newId("chapters", id),
        checklist: withTicks(fields.checklist),
        ...stamps(),
      };
      checkChapter(chapter);
      db.put("chapters", chapter);
      db.addEvent(info, "created", { chapter: chapter.id }, { chapter: null });
      return { body: chapter };
    }),
    command("patch", "chapter/:id/", async ({ id, request }, info) => {
      const before = find("chapters", id);
      const changes = await read(request, bodies.chapterUpdate);
      const chapter = {
        ...before,
        ...changes,
        checklist: changes.checklist
          ? withTicks(changes.checklist, before.checklist)
          : before.checklist,
        modified_date: now(),
      } as ChapterRead;
      checkChapter(chapter);
      db.put("chapters", chapter);
      db.addEvent(info, "updated", { chapter: id }, { chapter: before });
      return { body: chapter };
    }),
    command("delete", "chapter/:id/", async ({ id }, info) => {
      const chapter = find("chapters", id);
      const unlinked = db.unlinkChapter(id);
      db.remove("chapters", id);
      db.addEvent(info, "deleted", { chapter: id }, { chapter, unlinked });
      return { status: 204, body: null };
    }),
    command("post", "chapter/:id/tick/", async ({ id, request }, info) => {
      const before = find("chapters", id);
      const checklist = tickItems(
        before.checklist,
        await read(request, bodies.tick),
      );
      const chapter = { ...before, checklist, modified_date: now() };
      db.put("chapters", chapter);
      db.addEvent(info, "updated", { chapter: id }, { chapter: before });
      return { body: chapter };
    }),
    command("post", "chapter/:id/move/", async ({ id, request }, info) => {
      const before = find("chapters", id);
      const { days, missions } = await read(request, bodies.chapterMove);
      const old = missions.map((name) => {
        const mission = db.state.missions.find((row) => row.id === name);
        if (mission?.chapter !== id)
          throw invalid(
            "There is no such mission in this chapter.",
            "missions",
          );
        return mission;
      });
      const chapter: ChapterRead = {
        ...before,
        starts_on: addDays(before.starts_on, days),
        ends_on: before.ends_on && addDays(before.ends_on, days),
        modified_date: now(),
      };
      const after = old.map((mission) => moved(mission, days));
      db.put("chapters", chapter);
      for (const mission of after) db.put("missions", mission);
      db.addEvent(
        info,
        "updated",
        { chapter: id },
        { chapter: before, moved: old },
      );
      return { body: { chapter, missions: after } };
    }),

    /* Events */
    route("get", "event/", (call) => {
      const { searchParams } = call.url;
      const [mission, since, verb] = ["mission", "since", "verb"].map((name) =>
        searchParams.get(name),
      );
      const events = db.state.events
        .map(({ event }) => event)
        .filter(
          (event) =>
            (!mission || event.mission === mission) &&
            (!verb || event.verb === verb) &&
            (!since || Date.parse(event.occurred_at) >= Date.parse(since)) &&
            (searchParams.get("for_status") !== "true" || countsNow(event)),
        );
      if (searchParams.get("counted") !== "true") return list(call, events);
      const counted = events
        .filter(({ id, verb }) => verb !== "undone" && !db.isUndone(id))
        .map((event) => ({ ...event, ...db.countsOf(event.mission) }))
        .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
      // `list` turns them around: the newest first is what it is for.
      return list(call, counted.toReversed());
    }),
    command("post", "event/:id/undo/", async ({ id, request }, info) => {
      const { scope } = await read(request, bodies.undo);
      const target = db.state.events.find(({ event }) => event.id === id);
      if (!target) throw notFound();
      if (target.event.verb === "undone" || db.isUndone(id))
        throw new ApiError(409, "already_undone", "This was already undone.");
      const { batch_id } = target.event;
      const targets =
        scope === "batch" && batch_id
          ? db.state.events.filter(
              ({ event }) =>
                event.batch_id === batch_id &&
                event.verb !== "undone" &&
                !db.isUndone(event.id),
            )
          : [target];
      const events = targets.toReversed().map((stored, index) => {
        db.revert(stored);
        const { mission, place, chapter, occurrence_date } = stored.event;
        // Only the first one can carry the command ID of the request.
        const own = index === 0 ? {} : { command_id: crypto.randomUUID() };
        return db.addEvent({ ...info, ...own }, "undone", {
          mission,
          place,
          chapter,
          occurrence_date,
          reverts: stored.event.id,
        }).event;
      });
      return { body: { events } };
    }),

    /* AI and voice: canned, and the same for every sentence */
    route("post", "ai/command/", async ({ request }) => {
      const { text } = await read(request, bodies.aiCommand);
      const queued = nextQueued("blip.mock.ai.command");
      if (queued) return queued;
      const reply: DirectorReply = {
        commands: [
          {
            name: "create_mission",
            args: { title: text.slice(0, 120), kind: "chore" },
          },
        ],
        reply: "It's on the map.",
        question: null,
        options: [],
        mission_id: null,
        free_minutes: null,
        nearby: null,
      };
      return { body: reply };
    }),
    route("post", "ai/brief/", async ({ request }) => {
      const { snapshot } = await read(request, bodies.aiBrief);
      const queued = nextQueued("blip.mock.ai.brief");
      if (queued) return queued;
      const order = snapshot.missions.map(({ id }) => id);
      const brief: Brief = {
        headline: `${order.length} missions on the map.`,
        next_mission_id: order[0] ?? null,
        reason: "It comes first.",
        order,
      };
      return { body: brief };
    }),
    route("post", "ai/suggest/", async ({ request }) => {
      const { candidates } = await read(request, bodies.aiSuggest);
      const queued = nextQueued("blip.mock.ai.suggest");
      if (queued) return queued;
      const suggestions = candidates.slice(0, 3).map(({ ref, name }) => ({
        ref,
        title: `Take a walk to ${name}`,
        reason: "Close enough for a short walk.",
      }));
      return { body: { suggestions } };
    }),
    route("get", "ai/status/", () => ({
      body: {
        text: "ready",
        stt: "ready",
        tts: "ready",
        spent_this_month: 1.25,
        monthly_limit: 10,
      },
    })),
    route("post", "voice/session/", () => ({
      body: {
        provider: "fake",
        token: "mock-voice-token",
        expires_at: new Date(Date.now() + 180_000).toISOString(),
        max_seconds: 180,
        options: {},
      },
    })),
    route("post", "voice/speak/", async ({ request }) => {
      await read(request, bodies.speak);
      return new HttpResponse(silence(), {
        headers: { "Content-Type": "audio/wav" },
      });
    }),
  ];
}
