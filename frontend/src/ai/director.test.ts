import { askDirector, type Outcome } from "@/ai/director";
import { idOf, mission, world } from "@/ai/testWorld";
import { askInDialog } from "@/atoms/confirm";
import { db, server } from "@/mocks/server";
import { startSession } from "@/Utils/request/session";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

vi.mock("@/atoms/confirm", () => ({ askInDialog: vi.fn(async () => true) }));

const answer = (body: object) =>
  server.use(
    http.post("*/api/v1/ai/command/", () =>
      HttpResponse.json({
        commands: [],
        reply: "",
        question: null,
        options: [],
        mission_id: null,
        ...body,
      } as Record<string, unknown>),
    ),
  );

const ask = (text = "Post the parcel", signal?: AbortSignal) =>
  askDirector({
    text,
    earlier: [],
    source: "text",
    world: world({
      missions: [mission(1, { derived: { status: "upcoming" } })],
    }),
    signal,
  });

const create = (ref: string, title: string, after?: string[]) => ({
  name: "create_mission" as const,
  args: {
    ref,
    title,
    kind: "chore",
    starts_on: "2026-12-28",
    ...(after ? { after } : {}),
  },
});

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  vi.mocked(askInDialog).mockResolvedValue(true);
});

describe("askDirector: commands", () => {
  it("runs three commands with refs as one batch with one undo", async () => {
    answer({
      commands: [
        create("new-1", "Post the parcel"),
        create("new-2", "See the gallery", ["new-1"]),
        create("new-3", "Ferry"),
      ],
      reply: "Three on the map.",
    });
    const outcome = await ask();
    expect(outcome.type).toBe("done");
    if (outcome.type !== "done" || !outcome.batch) throw new Error("no batch");
    expect(outcome.reply).toBe("Three on the map.");
    expect(outcome.batch.ok).toBe(true);
    expect(outcome.batch.results).toHaveLength(3);
    const events = db.state.events.filter(
      ({ event }) => event.batch_id === outcome.batch?.batch_id,
    );
    expect(events).toHaveLength(3);
    expect(outcome.batch.undo).not.toBeNull();
    const undone = await outcome.batch.undo?.();
    expect(undone?.ok).toBe(true);
  });

  it("says nothing and changes nothing when the user declines a delete", async () => {
    vi.mocked(askInDialog).mockResolvedValueOnce(false);
    answer({
      commands: [
        {
          name: "delete_mission",
          args: { mission_id: db.state.missions[0].id },
        },
      ],
    });
    const before = db.state.missions.length;
    expect(await ask("Delete the ferry")).toEqual({ type: "declined" });
    expect(db.state.missions).toHaveLength(before);
  });

  it("keeps an undo when a second command fails", async () => {
    answer({
      commands: [
        create("new-1", "Post the parcel"),
        { name: "complete", args: { mission_id: idOf(999) } },
      ],
    });
    const outcome = await ask();
    expect(outcome.type).toBe("failed");
    if (outcome.type !== "failed") throw new Error("not failed");
    expect(outcome.reason).toBe("commands");
    expect(outcome.error).not.toBeNull();
    expect(outcome.undo).not.toBeNull();
  });

  it("fails with the reason commands when a proposal breaks the schema", async () => {
    answer({ commands: [{ name: "launch_rocket", args: {} }] });
    const outcome = await ask();
    expect(outcome).toMatchObject({
      type: "failed",
      reason: "commands",
      error: { code: "invalid" },
      undo: null,
    });
  });

  it("answers a list request with its kind", async () => {
    answer({ commands: [{ name: "list_missions", args: { kind: "chore" } }] });
    expect(await ask("What chores are left?")).toEqual({
      type: "list",
      kind: "chore",
    });
  });

  it("says a reply with no command is done", async () => {
    answer({ reply: "Nothing to change." });
    expect(await ask("Hello")).toEqual({
      type: "done",
      reply: "Nothing to change.",
      mission_id: null,
      batch: null,
    });
  });
});

describe("askDirector: questions", () => {
  it("offers the found places, then drop a pin and nowhere special", async () => {
    answer({
      commands: [{ name: "find_place", args: { query: "jetty" } }],
      question: "Where is the ferry?",
    });
    const outcome = (await ask("Where is the ferry")) as Extract<
      Outcome,
      { type: "question" }
    >;
    expect(outcome.type).toBe("question");
    expect(outcome.answers.map((answer) => answer.tap.type)).toEqual([
      "save_place",
      "drop_pin",
      "say",
    ]);
    const [first] = outcome.answers;
    expect(first.label).toBe("Harbour ferry jetty, Old town");
    expect(first.tap.type === "save_place" && first.tap.result.name).toBe(
      "Harbour ferry jetty",
    );
  });

  it("gives only the last two when the search fails", async () => {
    server.use(
      http.get("*/api/v1/place/search_external/", () =>
        HttpResponse.json(
          { errors: [{ type: "server_error", msg: "Down." }] },
          { status: 500 },
        ),
      ),
    );
    answer({
      commands: [{ name: "find_place", args: { query: "jetty" } }],
      question: "Where is the ferry?",
    });
    const outcome = (await ask()) as Extract<Outcome, { type: "question" }>;
    expect(outcome.answers.map((answer) => answer.tap.type)).toEqual([
      "drop_pin",
      "say",
    ]);
  });

  it("gives one answer for each option when there is no search", async () => {
    answer({ question: "Which day?", options: ["Monday", "Tuesday"] });
    expect(await ask()).toEqual({
      type: "question",
      question: "Which day?",
      answers: [
        { label: "Monday", tap: { type: "say", text: "Monday" } },
        { label: "Tuesday", tap: { type: "say", text: "Tuesday" } },
      ],
    });
  });
});

describe("askDirector: failures", () => {
  it("is offline when the network fails", async () => {
    server.use(http.post("*/api/v1/ai/command/", () => HttpResponse.error()));
    expect(await ask()).toEqual({
      type: "failed",
      reason: "offline",
      error: null,
      undo: null,
    });
  });

  it("is over the limit when the spending limit is reached", async () => {
    server.use(
      http.post("*/api/v1/ai/command/", () =>
        HttpResponse.json(
          { errors: [{ type: "spending_limit", msg: "Used up." }] },
          { status: 429 },
        ),
      ),
    );
    expect(await ask()).toMatchObject({ type: "failed", reason: "limit" });
  });

  it("is unavailable when the provider fails", async () => {
    server.use(
      http.post("*/api/v1/ai/command/", () =>
        HttpResponse.json(
          { errors: [{ type: "provider_unavailable", msg: "Later." }] },
          { status: 503 },
        ),
      ),
    );
    expect(await ask()).toMatchObject({
      type: "failed",
      reason: "unavailable",
    });
  });

  it("is unavailable when the answer has no commands, reply or question", async () => {
    answer({});
    expect(await ask()).toMatchObject({
      type: "failed",
      reason: "unavailable",
    });
  });
});

describe("askDirector: a broken answer never throws", () => {
  it.each([
    ["an array in commands with null", { commands: [null] }],
    [
      "a command without args",
      {
        commands: [{ name: "list_missions" }],
        reply: "",
        question: null,
        options: [],
        mission_id: null,
      },
    ],
    ["null", null],
    ["a plain text", "Sure, done."],
  ])("%s is unavailable", async (_, body) => {
    server.use(
      http.post("*/api/v1/ai/command/", () =>
        typeof body === "string"
          ? new HttpResponse(body, {
              headers: { "Content-Type": "text/plain" },
            })
          : HttpResponse.json(body),
      ),
    );
    expect(await ask()).toMatchObject({
      type: "failed",
      reason: "unavailable",
    });
  });
});

describe("askDirector: cancel", () => {
  it("is cancelled when the signal was aborted before the answer", async () => {
    const controller = new AbortController();
    controller.abort();
    answer({ reply: "Done." });
    expect(await ask("Hello", controller.signal)).toEqual({
      type: "cancelled",
    });
  });

  it("is cancelled when the caller aborts while the answer is on its way", async () => {
    server.use(
      http.post("*/api/v1/ai/command/", async () => {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        return HttpResponse.json({
          commands: [],
          reply: "Done.",
          question: null,
          options: [],
          mission_id: null,
        });
      }),
    );
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    expect(await ask("Hello", controller.signal)).toEqual({
      type: "cancelled",
    });
  });
});

describe("askDirector: partial failure", () => {
  it("undo really takes back the command that worked", async () => {
    const before = db.state.missions.length;
    answer({
      commands: [
        create("new-1", "Undo probe mission"),
        { name: "complete", args: { mission_id: idOf(999) } },
      ],
    });
    const outcome = await ask();
    expect(outcome.type).toBe("failed");
    expect(
      db.state.missions.some((row) => row.title === "Undo probe mission"),
    ).toBe(true);
    if (outcome.type !== "failed" || !outcome.undo) throw new Error("no undo");
    const undone = await outcome.undo();
    expect(undone.ok).toBe(true);
    expect(
      db.state.missions.some((row) => row.title === "Undo probe mission"),
    ).toBe(false);
    expect(db.state.missions).toHaveLength(before);
  });
});

describe("askDirector: a trip", () => {
  const map = { name: "unlock_area", args: { place_name: "Lisbon" } };
  const trip = { commands: [create("new-1", "Lisbon"), map], reply: "Lisbon." };
  const cities = (...names: string[]) =>
    server.use(
      http.get("*/api/v1/place/search_external/", () =>
        HttpResponse.json({
          results: names.map((name) => ({
            name,
            address: "",
            category: "other",
            osm_id: "relation/1",
            latitude: 41.8933,
            longitude: 12.4829,
          })),
        }),
      ),
    );
  const unlocked = () => db.state.areas.map(({ cell }) => cell);
  let failure: MockInstance<typeof toast.error>;
  beforeEach(() => {
    failure = vi.spyOn(toast, "error");
  });

  it("brings the map along with the mission, which has the only undo", async () => {
    cities("Lisbon");
    answer(trip);
    const outcome = await ask("I'm going to Lisbon on Friday");
    if (outcome.type !== "done") throw new Error(outcome.type);
    expect(outcome.batch?.results.map(({ name }) => name)).toEqual([
      "create_mission",
    ]);
    await vi.waitFor(() => expect(unlocked()).toContain("10/547/380"));
    await outcome.batch?.undo?.();
    expect(unlocked()).toContain("10/547/380");
    expect(failure).not.toHaveBeenCalled();
  });

  it("keeps the mission when the city is not found, and says so", async () => {
    cities();
    answer(trip);
    const before = db.state.missions.length;
    const outcome = await ask("I'm going to Lisbon on Friday");
    expect(outcome.type).toBe("done");
    expect(db.state.missions).toHaveLength(before + 1);
    await vi.waitFor(() =>
      expect(failure).toHaveBeenCalledWith("Lisbon didn't unlock"),
    );
  });

  it("says why the server has no room for it", async () => {
    cities("Lisbon");
    const msg = "This server keeps at most 60 areas. Remove one first.";
    server.use(
      http.post("*/api/v1/area/", () =>
        HttpResponse.json(
          { errors: [{ type: "area_limit", msg }] },
          { status: 409 },
        ),
      ),
    );
    answer(trip);
    expect((await ask()).type).toBe("done");
    await vi.waitFor(() => expect(failure).toHaveBeenCalledWith(msg));
  });

  it("unlocks nothing when the plan failed", async () => {
    cities("Lisbon");
    const wrong = { name: "complete", args: { mission_id: idOf(999) } };
    answer({ commands: [wrong, map] });
    expect((await ask()).type).toBe("failed");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unlocked()).toEqual(["10/728/483"]);
  });

  it("fails like any other command when only the map was asked for", async () => {
    cities();
    answer({ commands: [map], reply: "On its way." });
    expect(await ask("Get me the map of Lisbon")).toMatchObject({
      type: "failed",
      reason: "commands",
      error: { code: "not_found" },
    });
  });
});

describe("askDirector: answer labels are finished text", () => {
  it("labels drop a pin and nowhere special in words", async () => {
    answer({
      commands: [{ name: "find_place", args: { query: "zzz" } }],
      question: "Where?",
    });
    const outcome = await ask();
    expect(outcome).toMatchObject({ type: "question" });
    if (outcome.type !== "question") throw new Error("not a question");
    expect(outcome.answers.map((item) => item.label)).toEqual([
      "Drop a pin",
      "Nowhere special",
    ]);
    expect(outcome.answers[1].tap).toEqual({
      type: "say",
      text: "Nowhere special",
    });
  });
});

describe("askDirector: what a conversation adds", () => {
  const input = {
    text: "Delete the parcel",
    earlier: [],
    source: "voice" as const,
    world: world({ missions: [mission(1)] }),
  };
  const parcel = "20000000-0000-4000-8000-000000000004";
  const remove = { name: "delete_mission", args: { mission_id: parcel } };

  it("tells the line before anything runs, and a no drops the answer", async () => {
    answer({ commands: [create("new-1", "Parcel")], reply: "Added." });
    const mayRun = vi.fn(async () => false);
    expect(await askDirector({ ...input, mayRun })).toEqual({
      type: "cancelled",
    });
    expect(mayRun).toHaveBeenCalledExactlyOnceWith("Added.");
    expect(db.state.events).toHaveLength(0);
  });

  it("asks for a yes the way the caller wants", async () => {
    answer({ commands: [remove], reply: "Gone." });
    const confirm = vi.fn(async () => false);
    expect(await askDirector({ ...input, confirm })).toEqual({
      type: "declined",
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(db.state.events).toHaveLength(0);
  });
});
