/** Holds the frontend to the files in docs/contracts and docs/design. */
import { aiCommandSchemas, type CommandName } from "@/commands/schemas";
import { LOCK_REASONS, MISSION_STATUSES } from "@/engine/types";
import { NAMESPACES } from "@/i18n";
import { seed } from "@/mocks/db";
import { db } from "@/mocks/server";
import commandContract from "@contracts/commands.schema.json";
import engineCases from "@contracts/engine-cases.json";
import examples from "@contracts/examples/index.json";
import designTexts from "@design/messages.en.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(join(import.meta.dirname, path), "utf8"));

const example = (operation: string) => {
  const entry = examples.find(({ operation_id }) => operation_id === operation);
  return read(`../../docs/contracts/examples/${entry?.file}`);
};
const id = "20000000-0000-4000-8000-000000000001";
const placeId = "10000000-0000-4000-8000-000000000001";
/** Of the sample chapter, with a list. */
const pierId = "20000000-0000-4000-8000-000000000022";
const chapterId = "a0000000-0000-4000-8000-000000000001";

/** These hold different things in different rows. */
const VARIES = new Set([
  "recurrence",
  "overrides",
  "opening_rules",
  "commands",
  "options",
]);

/** The shape of an answer: its keys at every level, without the values. */
function shape(value: unknown): unknown {
  if (Array.isArray(value))
    return typeof value[0] === "object" ? [shape(value[0])] : "list";
  if (typeof value !== "object" || value === null) return typeof value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => [
        key,
        VARIES.has(key) || child === null || typeof child !== "object"
          ? "any"
          : shape(child),
      ]),
  );
}

describe("the mock server", () => {
  const snapshot = {
    now: "2027-01-01T09:00",
    weekday: "Friday",
    timezone: "UTC",
    missions: [],
    places: [],
    chapters: [],
  };
  const subscription = {
    endpoint: "https://push.example/one",
    expirationTime: null,
    keys: { p256dh: "key", auth: "secret" },
  };
  const bodies: Record<string, object> = {
    auth_login: { username: "player", password: "any" },
    auth_token_refresh: { refresh: "mock-refresh.a" },
    user_me_update: { timezone: "Asia/Tokyo" },
    user_token_create: { name: "Laptop agent" },
    place_create: { name: "A", latitude: 1, longitude: 2, source: "pin" },
    place_partial_update: { notes: "New" },
    mission_create: { title: "A", kind: "chore", starts_on: "2027-01-01" },
    mission_partial_update: { title: "New" },
    mission_set_days: {
      days: [
        {
          date: "2027-01-01",
          window_start: null,
          window_end: null,
          cancelled: true,
        },
      ],
    },
    mission_tick: {
      items: ["b0000000-0000-4000-8000-000000000011"],
      ticked_for: "2026-12-28",
    },
    chapter_create: {
      title: "A",
      starts_on: "2027-01-01",
      checklist: [{ id: pierId, text: "Socks" }],
    },
    chapter_partial_update: { ends_on: null },
    chapter_tick: {
      items: ["b0000000-0000-4000-8000-000000000001"],
      ticked_for: null,
    },
    chapter_move: { days: 1, missions: [pierId] },
    mission_record: { verb: "completed", occurrence_date: "2027-01-01" },
    ai_command: { text: "Water the plants", source: "text", snapshot },
    ai_brief: { snapshot },
    ai_suggest: {
      snapshot,
      free_minutes: 60,
      candidates: [
        {
          ref: "c1",
          name: "Tamarind Park",
          category: "outdoors",
          distance: "about 700 m",
          open_until: null,
        },
      ],
    },
    voice_session: {},
    voice_speak: { text: "Done" },
    event_undo: { scope: "event" },
    area_create: { cell: "10/1/2" },
    area_partial_update: { name: "New" },
    area_by_name: { name: "Harbour, Sample country" },
    alert_settings_update: { minutes_before: 5 },
    alert_plan: [
      {
        mission_id: id,
        occurrence_date: "2026-12-28",
        kind: "starts",
        at: "2026-12-28T00:55:00Z",
        about: "2026-12-28T06:40",
      },
    ],
    alert_subscription_create: subscription,
    alert_subscription_test: { mission_id: id },
  };
  const send = (method: string, path: string, body?: object) =>
    fetch(`http://api.test${path}`, {
      method,
      headers: {
        Authorization: `Bearer mock-access.${Date.now() + 60_000}.a`,
        "Content-Type": "application/json",
        "Blip-Command-Id": crypto.randomUUID(),
      },
      body: body && JSON.stringify(body),
    });

  it.each(examples.map((entry) => [entry.operation_id, entry] as const))(
    "answers %s like the example",
    async (operation, { method, path, status, content_type }) => {
      db.reset(
        seed(operation.startsWith("chapter") || operation.endsWith("tick")),
      );
      const recorded = await send(
        "POST",
        `/api/v1/mission/${id}/record/`,
        bodies.mission_record,
      );
      const event = (await recorded.json()) as { id: string };
      const made = await send(
        "POST",
        "/api/v1/user/token/",
        bodies.user_token_create,
      );
      const token = (await made.json()) as { id: string };
      const asked = await send("POST", "/api/v1/area/", bodies.area_create);
      const area = (await asked.json()) as { id: string };
      const subscribed = await send(
        "POST",
        "/api/v1/alert/subscription/",
        subscription,
      );
      const browser = (await subscribed.json()) as { id: string };
      const target = path.includes("/event/")
        ? event.id
        : path.includes("/token/")
          ? token.id
          : path.includes("/area/")
            ? area.id
            : path.includes("/subscription/")
              ? browser.id
              : path.includes("/place/")
                ? placeId
                : path.includes("/chapter/")
                  ? chapterId
                  : operation === "mission_tick"
                    ? pierId
                    : id;
      const query = operation === "place_search_external" ? "?q=a" : "";
      const response = await send(
        method,
        path.replace("{id}", target) + query,
        bodies[operation],
      );
      expect(response.status).toBe(status);
      const type = response.headers.get("Content-Type");
      expect(type?.split("/")[0]).toBe(content_type?.split("/")[0]);
      if (content_type !== "application/json") return;
      expect(shape(await response.json())).toEqual(shape(example(operation)));
    },
  );
});

describe("the command contract", () => {
  it("shows the AI no position, and no part of the grid", () => {
    const text = JSON.stringify(commandContract);
    expect(Object.keys(commandContract.$defs)).toHaveLength(20);
    expect(text).not.toMatch(/"(position|latitude|longitude|cells?)"/);
  });

  it("accepts the commands of the example reply", () => {
    const { commands } = example("ai_command") as {
      commands: { name: CommandName; args: unknown }[];
    };
    for (const { name, args } of commands)
      expect(aiCommandSchemas[name].safeParse(args).error).toBeUndefined();
  });
});

it("the engine types know every status and reason of the cases", () => {
  const seen = engineCases.cases.map(({ expect }) => expect);
  // No case ends in "skipped", which BUILD.md names, so this is one way only.
  for (const { status, reason } of seen) {
    expect(MISSION_STATUSES).toContain(status);
    if (reason) expect(LOCK_REASONS).toContain(reason);
  }
});

describe("texts", () => {
  const flatten = (value: object, prefix = ""): Record<string, string> =>
    Object.assign(
      {},
      ...Object.entries(value).map(([key, child]: [string, unknown]) =>
        typeof child === "string"
          ? { [prefix + key]: child }
          : flatten(child as object, `${prefix}${key}.`),
      ),
    ) as Record<string, string>;
  const texts = (language: string, name: string) =>
    flatten(read(`../public/locale/${language}/${name}.json`) as object);

  it.each(NAMESPACES)("%s has the words of the design", (name) => {
    const design = (designTexts as unknown as Record<string, object>)[name];
    if (design) expect(texts("en", name)).toMatchObject(flatten(design));
  });
});
