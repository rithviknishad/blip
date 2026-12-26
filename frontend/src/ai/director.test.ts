import { askDirector, type Outcome } from "@/ai/director";
import { derived, idOf, mission, world } from "@/ai/testWorld";
import type { DirectorReply } from "@/ai/types";
import { askInDialog } from "@/atoms/confirm";
import { db, server } from "@/mocks/server";
import { startSession } from "@/Utils/request/session";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({ deriveStatus: vi.fn() }));
vi.mock("@/engine", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  deriveStatus: engine.deriveStatus,
  deriveWorld: () => ({}),
}));
vi.mock("@/atoms/confirm", () => ({ askInDialog: vi.fn(async () => true) }));
engine.deriveStatus.mockImplementation(({ now }) =>
  derived("upcoming", { occurrence_date: now.slice(0, 10) }),
);

const answer = (body: Partial<Record<keyof DirectorReply, unknown>>) =>
  server.use(
    http.post("*/api/v1/ai/command/", () =>
      HttpResponse.json({
        commands: [],
        reply: "",
        question: null,
        options: [],
        mission_id: null,
        ...body,
      }),
    ),
  );

const ask = (text = "Post the parcel") =>
  askDirector({
    text,
    earlier: [],
    source: "text",
    world: world({
      missions: [mission(1, { derived: { status: "upcoming" } })],
    }),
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
