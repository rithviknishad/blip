import { askDirector, type Answer, type Outcome } from "@/ai/director";
import { planAtom } from "@/ai/replan/confirmPlan";
import { idOf, mission } from "@/ai/testWorld";
import {
  barTextAtom,
  completedTitleAtom,
  hiddenKindsAtom,
  showOnMapAtom,
} from "@/atoms/hud";
import { aiOnAtom } from "@/atoms/settings";
import { CommandError, dispatch, type BatchResult } from "@/commands";
import { testWorldWithChapter } from "@/components/Chapter/fixtures";
import {
  directorAtom,
  firstOfNextMonth,
  forgetDirector,
  resetDirector,
  useDirector,
} from "@/components/Director/useDirector";
import { toastWithUndo } from "@/lib/undoToast";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { act, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { navigate, testState } = vi.hoisted(() => ({
  navigate: vi.fn(),
  testState: { missions: [] as unknown[], chapters: [] as unknown[] },
}));

vi.mock("@/ai/director", () => ({ askDirector: vi.fn() }));
vi.mock("@/lib/undoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("@/commands", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  dispatch: vi.fn(),
}));
vi.mock("@/world/useWorld", async () => {
  const { world } = await import("@/ai/testWorld");
  return {
    useWorld: () =>
      world({
        missions: testState.missions as never,
        chapters: testState.chapters as never,
      }),
  };
});

const [festival] = testWorldWithChapter().chapters;
const store = getDefaultStore();
const ask = vi.mocked(askDirector);
const toast = vi.mocked(toastWithUndo);
const save = vi.mocked(dispatch);

const undo = vi.fn();
const created = (id: string, kind = "chore") =>
  ({
    name: "create_mission",
    ok: true,
    data: { ...mission(1), id, kind },
  }) as never;
const batch = (results: unknown[]) =>
  ({ batch_id: "b", ok: true, results, undo }) as unknown as BatchResult;

const done = (
  patch: Partial<Extract<Outcome, { type: "done" }>> = {},
): Outcome => ({
  type: "done",
  reply: "",
  mission_id: null,
  batch: null,
  ...patch,
});

function setup() {
  return renderHook(() => useDirector());
}

async function run(
  hook: ReturnType<typeof setup>,
  text: string,
  outcome: Outcome,
) {
  ask.mockResolvedValueOnce(outcome);
  let result: Outcome | null = null;
  await act(async () => {
    result = await hook.result.current.ask(text);
  });
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  forgetDirector();
  testState.missions = [mission(1)];
  testState.chapters = [festival];
  queryClient.removeQueries({ queryKey: queries.chapters().queryKey });
  queryClient.removeQueries({ queryKey: queries.missions().queryKey });
  ask.mockResolvedValue(done());
  save.mockReset();
  queryClient.removeQueries({ queryKey: queries.aiStatus().queryKey });
  store.set(aiOnAtom, true);
  resetDirector();
  store.set(hiddenKindsAtom, []);
  store.set(showOnMapAtom, null);
  store.set(barTextAtom, null);
});

describe("the notice about a chapter", () => {
  const said = async (...results: { name: string; data: unknown }[]) => {
    await run(
      setup(),
      "words",
      done({ batch: batch(results.map((one) => ({ ok: true, ...one }))) }),
    );
    return toast.mock.lastCall?.[0];
  };
  const update = (data: object) => ({
    name: "update_chapter",
    data: { ...festival, ...data },
  });

  it("names a new one, whatever is in it", async () => {
    const trip = { ...festival, id: "trip", title: "Lagoon weekend" };
    expect(
      await said({ name: "create_chapter", data: trip }, created("m-1")),
    ).toBe("Lagoon weekend saved");
    // The map goes to its missions.
    expect(store.get(showOnMapAtom)).toEqual(["m-1"]);
  });

  it("says what became of it", async () => {
    const now = "2026-12-28T06:20:00Z";
    expect(await said(update({ title: "Lights" }))).toBe("Lights saved");
    expect(await said(update({ focused_at: now }))).toBe(
      "Lantern festival is in focus",
    );
    expect(await said(update({ ended_at: now }))).toBe(
      "Lantern festival ended",
    );
    testState.chapters = [{ ...festival, ended_at: now }];
    expect(await said(update({ ended_at: null }))).toBe(
      "Lantern festival is open again",
    );
  });

  it("shows where its missions went", async () => {
    const data = { chapter: festival, missions: [mission(2), mission(3)] };
    expect(await said({ name: "move_chapter", data })).toBe(
      "Lantern festival moved",
    );
    expect(store.get(showOnMapAtom)).toEqual([idOf(2), idOf(3)]);
  });

  it("names one that is gone, also with its missions", async () => {
    queryClient.setQueryData(queries.chapters().queryKey, []);
    queryClient.setQueryData(queries.missions().queryKey, []);
    expect(await said({ name: "delete_chapter", data: null })).toBe(
      "Lantern festival deleted",
    );
  });

  it("says how much of a list is left", async () => {
    const [first, ...rest] = festival.checklist;
    const list = (ticked_for: string | null) => ({
      name: "tick_items",
      data: {
        ...festival,
        checklist: [first, ...rest.map((item) => ({ ...item, ticked_for }))],
      },
    });
    expect(await said(list(null))).toBe("Lantern festival: 2 left");
    expect(await said(list("2026-12-28"))).toBe("Lantern festival: All ticked");
  });
});

describe("outcome: done", () => {
  it("two missions from one sentence give one notice with their number, and undo", async () => {
    const hook = setup();
    await run(
      hook,
      "Post the parcel, then the gallery",
      done({
        batch: batch([created("m-1"), created("m-2")]),
      }),
    );
    expect(toast).toHaveBeenCalledWith("2 missions on the map.", undo);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(store.get(showOnMapAtom)).toEqual(["m-1", "m-2"]);
    expect(store.get(directorAtom).phase).toBe("idle");
  });

  it("one mission gives the one-mission notice", async () => {
    const hook = setup();
    await run(
      hook,
      "Post the parcel",
      done({ batch: batch([created("m-1")]) }),
    );
    expect(toast).toHaveBeenCalledWith("On the map.", undo);
  });

  it("one set_days gives the days notice with the title, and shows a hidden kind again", async () => {
    store.set(hiddenKindsAtom, ["chore", "main"]);
    const hook = setup();
    const changed = {
      name: "set_days",
      ok: true,
      data: {
        ...mission(1),
        title: "Catch the ferry",
        kind: "chore",
        overrides: [{ date: "2026-12-29" }],
      },
    } as never;
    await run(hook, "Tuesday off", done({ batch: batch([changed]) }));
    expect(toast).toHaveBeenCalledWith("Catch the ferry: 1 day set.", undo);
    expect(store.get(hiddenKindsAtom)).toEqual(["main"]);
  });

  it("with a mission_id and no batch, it goes to the mission's card", async () => {
    const hook = setup();
    await run(hook, "What now?", done({ mission_id: idOf(1) }));
    expect(navigate).toHaveBeenCalledWith({
      to: "/missions/$missionId",
      params: { missionId: idOf(1) },
    });
  });

  it("without a batch, the reply becomes the line", async () => {
    const hook = setup();
    await run(hook, "Hello", done({ reply: "Ferry at 6:40." }));
    expect(store.get(directorAtom).line).toBe("Ferry at 6:40.");
    expect(toast).not.toHaveBeenCalled();
  });
});

it("a plan is asked for on its own card, as in a conversation", async () => {
  const hook = setup();
  await run(hook, "Move everything", done());
  const move = (n: number) => ({
    name: "update_mission" as const,
    args: { mission_id: idOf(n), window_start: "16:00" },
  });
  testState.missions = [mission(1), mission(2)];
  hook.rerender();
  await run(hook, "Move everything", done());
  const { confirm } = ask.mock.calls[1][0];
  const yes = confirm!({ commands: [move(1), move(2)], source: "text" });
  expect(store.get(planAtom)?.effects).toHaveLength(2);
  store.get(planAtom)!.answer(true);
  expect(await yes).toBe(true);
});

describe("outcome: question", () => {
  it("opens the question with its answers, and grows earlier, at most 3", async () => {
    const hook = setup();
    const question = (q: string): Outcome => ({
      type: "question",
      question: q,
      answers: [{ label: "Dock", tap: { type: "say", text: "Dock" } }],
    });
    await run(hook, "Return the ladder", question("Where is it?"));
    const state = store.get(directorAtom);
    expect(state.phase).toBe("question");
    expect(state.line).toBe("Where is it?");
    expect(state.answers).toHaveLength(1);
    expect(state.earlier).toEqual([
      { text: "Return the ladder", question: "Where is it?" },
    ]);

    await run(hook, "Dock", question("Q2"));
    await run(hook, "x", question("Q3"));
    await run(hook, "y", question("Q4"));
    expect(store.get(directorAtom).earlier).toHaveLength(3);
  });

  it("a new text while a question is open is sent with the earlier turns", async () => {
    const hook = setup();
    await run(hook, "Return the ladder", {
      type: "question",
      question: "Where is it?",
      answers: [],
    });
    await run(hook, "Dock", done());
    expect(ask.mock.calls[1][0]).toMatchObject({
      text: "Dock",
      earlier: [{ text: "Return the ladder", question: "Where is it?" }],
    });
  });
});

describe("outcome: list", () => {
  it("goes to the missions and hides the other two kinds", async () => {
    const hook = setup();
    await run(hook, "What is main?", { type: "list", kind: "main" });
    expect(navigate).toHaveBeenCalledWith({ to: "/missions" });
    expect(store.get(hiddenKindsAtom)).toEqual(["chore", "exploration"]);
  });
});

describe("outcomes that keep the words", () => {
  it("declined says nothing and keeps the words", async () => {
    const hook = setup();
    const outcome = await run(hook, "Delete it", { type: "declined" });
    expect(outcome).toEqual({ type: "declined" });
    expect(toast).not.toHaveBeenCalled();
  });

  it("cancelled says nothing and keeps the words", async () => {
    const hook = setup();
    const outcome = await run(hook, "Delete it", { type: "cancelled" });
    expect(outcome).toEqual({ type: "cancelled" });
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("outcome: failed", () => {
  it("offline says the server cannot be reached", async () => {
    await run(setup(), "x", {
      type: "failed",
      reason: "offline",
      error: null,
      undo: null,
    });
    expect(toast).toHaveBeenCalledWith(
      "Can't reach Blip. Check that your private network is on.",
      null,
      "failed",
    );
  });

  it("limit says when the budget resets", async () => {
    await run(setup(), "x", {
      type: "failed",
      reason: "limit",
      error: null,
      undo: null,
    });
    expect(toast).toHaveBeenCalledWith(
      `This month's AI budget is used up. It resets on 1 January.`,
      null,
      "failed",
    );
  });

  it("the limit date is the 1st of next month on the world's clock, not the device's", () => {
    expect(firstOfNextMonth("2026-12-28T06:20")).toBe("1 January");
    expect(firstOfNextMonth("2026-03-02T23:59")).toBe("1 April");
  });

  it("unavailable says the words are still here", async () => {
    await run(setup(), "x", {
      type: "failed",
      reason: "unavailable",
      error: null,
      undo: null,
    });
    expect(toast).toHaveBeenCalledWith(
      "That didn't go through. Your words are still here.",
      null,
      "failed",
    );
  });

  it("commands shows the command's sentence, with its undo", async () => {
    const error = new CommandError("server", {
      detail: "The place is not there.",
    });
    await run(setup(), "x", {
      type: "failed",
      reason: "commands",
      error,
      undo,
    });
    expect(toast).toHaveBeenCalledWith(
      "The place is not there.",
      undo,
      "failed",
    );
  });
});

describe("answers", () => {
  it("say asks again with that text", async () => {
    const hook = setup();
    ask.mockResolvedValueOnce(done());
    await act(async () => {
      await hook.result.current.answer({
        type: "say",
        text: "Nowhere special",
      });
    });
    expect(ask.mock.calls[0][0]).toMatchObject({ text: "Nowhere special" });
  });

  it("save_place saves the place, then asks again with its name", async () => {
    const hook = setup();
    save.mockResolvedValueOnce({
      ok: true,
      data: { name: "Harbour gallery" },
    } as never);
    ask.mockResolvedValueOnce(done());
    const result = {
      name: "Harbour gallery",
      address: "",
      category: "culture",
      osm_id: "osm-1",
    } as never;
    await act(async () => {
      await hook.result.current.answer({ type: "save_place", result });
    });
    expect(save).toHaveBeenCalledWith(
      "save_place",
      {
        name: "Harbour gallery",
        category: "culture",
        search_result_id: "osm-1",
      },
      { source: "text" },
    );
    expect(ask.mock.calls[0][0]).toMatchObject({ text: "Harbour gallery" });
  });

  it("drop a pin puts the first earlier text back into the field and opens the place form", async () => {
    const hook = setup();
    await run(hook, "Return the ladder", {
      type: "question",
      question: "Where is it?",
      answers: [],
    });
    await act(async () => {
      await hook.result.current.answer({ type: "drop_pin" });
    });
    expect(store.get(barTextAtom)).toBe("Return the ladder");
    expect(navigate).toHaveBeenCalledWith({ to: "/places/new" });
    expect(store.get(directorAtom).phase).toBe("idle");
  });
});

describe("limits and repeats", () => {
  it("cancels after 15 seconds and counts it as unavailable", async () => {
    vi.useFakeTimers();
    ask.mockImplementation(
      ({ signal }) =>
        new Promise((resolve) =>
          signal?.addEventListener("abort", () =>
            resolve({ type: "cancelled" }),
          ),
        ),
    );
    const hook = setup();
    let outcome: Outcome | null = null;
    const pending = act(async () => {
      outcome = await hook.result.current.ask("Slow one");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_999);
    });
    expect(toast).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await pending;
    expect(outcome).toEqual({
      type: "failed",
      reason: "unavailable",
      error: null,
      undo: null,
    });
    expect(toast).toHaveBeenCalledWith(
      "That didn't go through. Your words are still here.",
      null,
      "failed",
    );
    vi.useRealTimers();
  });

  it("a second ask while the first runs does nothing", async () => {
    let finish: (value: Outcome) => void = () => undefined;
    ask.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const hook = setup();
    let first: Promise<Outcome | null> | undefined;
    await act(async () => {
      first = hook.result.current.ask("one");
    });
    let second: Outcome | null = { type: "cancelled" };
    await act(async () => {
      second = await hook.result.current.ask("two");
    });
    expect(second).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(done());
      await first;
    });
  });

  it("reset cancels a request still running and says nothing", async () => {
    ask.mockImplementationOnce(
      ({ signal }) =>
        new Promise((resolve) =>
          signal?.addEventListener("abort", () =>
            resolve({ type: "cancelled" }),
          ),
        ),
    );
    const hook = setup();
    let pending: Promise<Outcome | null> | undefined;
    await act(async () => {
      pending = hook.result.current.ask("Never mind");
    });
    act(() => hook.result.current.reset());
    await act(async () => {
      await pending;
    });
    expect(store.get(directorAtom).phase).toBe("idle");
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("round 2: asking and saving", () => {
  const place = {
    name: "Harbour gallery",
    address: "",
    category: "culture",
    osm_id: "osm-1",
  } as never;
  const question = (
    answers: Answer[] = [
      { label: "Harbour gallery", tap: { type: "save_place", result: place } },
    ],
  ): Outcome => ({
    type: "question",
    question: "Where?",
    answers,
  });

  it("an answer tap asks nothing while AI is off", async () => {
    const hook = setup();
    await run(
      hook,
      "Return the ladder",
      question([{ label: "Dock", tap: { type: "say", text: "Dock" } }]),
    );
    store.set(aiOnAtom, false);
    await act(async () => {
      await hook.result.current.answer({ type: "say", text: "Dock" });
    });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("nothing is asked when the status says the AI is off or over its limit", async () => {
    queryClient.setQueryData(queries.aiStatus().queryKey, {
      text: "limit_reached",
      stt: "ready",
      tts: "ready",
      spent_this_month: 10,
      monthly_limit: 10,
    });
    const hook = setup();
    await act(async () => {
      await hook.result.current.ask("Post the parcel");
    });
    expect(ask).not.toHaveBeenCalled();
  });

  it("a double tap on a place saves it once", async () => {
    let finish: (value: unknown) => void = () => undefined;
    save.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)) as never,
    );
    ask.mockResolvedValue(done());
    const hook = setup();
    await run(hook, "Return the ladder", question());
    let first: Promise<unknown> = Promise.resolve();
    await act(async () => {
      first = hook.result.current.answer({ type: "save_place", result: place });
      void hook.result.current.answer({ type: "save_place", result: place });
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.get(directorAtom).phase).toBe("thinking");
    await act(async () => {
      finish({
        ok: true,
        data: { id: "p-1", name: "Harbour gallery" },
        undo: null,
      });
      await first;
    });
  });

  it("X during a save stops the ask that comes after it", async () => {
    let finish: (value: unknown) => void = () => undefined;
    save.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)) as never,
    );
    const hook = setup();
    await run(hook, "Return the ladder", question());
    let pending: Promise<unknown> = Promise.resolve();
    await act(async () => {
      pending = hook.result.current.answer({
        type: "save_place",
        result: place,
      });
    });
    act(() => hook.result.current.reset());
    await act(async () => {
      finish({
        ok: true,
        data: { id: "p-1", name: "Harbour gallery" },
        undo: null,
      });
      await pending;
    });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("a place saved before a failed ask is not saved again when its option is tapped again", async () => {
    save.mockResolvedValue({
      ok: true,
      data: { id: "p-1", name: "Harbour gallery" },
      undo: null,
    } as never);
    ask
      .mockResolvedValueOnce({
        type: "failed",
        reason: "unavailable",
        error: null,
        undo: null,
      })
      .mockResolvedValueOnce(done());
    const hook = setup();
    await run(hook, "Return the ladder", question());
    await act(async () => {
      await hook.result.current.answer({ type: "save_place", result: place });
    });
    await act(async () => {
      await hook.result.current.answer({ type: "save_place", result: place });
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledTimes(3);
    // The director can only use a place that is in the world it is given.
    expect(ask.mock.calls[1][0].world.places.map(({ id }) => id)).toContain(
      "p-1",
    );
    expect(ask.mock.calls[2][0]).toMatchObject({ text: "Harbour gallery" });
  });

  it("sign-out clears the exchange, and a late answer does not come back", async () => {
    startSession({ access: "mock-access.1.a", refresh: "mock-refresh.a" });
    const hook = setup();
    await run(
      hook,
      "Return the ladder",
      question([{ label: "Dock", tap: { type: "say", text: "Dock" } }]),
    );
    let finish: (value: Outcome) => void = () => undefined;
    ask.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    let pending: Promise<unknown> = Promise.resolve();
    await act(async () => {
      pending = hook.result.current.ask("Dock");
    });
    act(() => endSession());
    expect(store.get(directorAtom)).toMatchObject({
      phase: "idle",
      line: null,
      answers: [],
    });
    await act(async () => {
      finish(done({ reply: "Late." }));
      await pending;
    });
    expect(store.get(directorAtom).line).toBeNull();
  });
});

describe("round 2: notices for every write", () => {
  it("an update with no reply still says what was saved, with Undo", async () => {
    const hook = setup();
    await run(
      hook,
      "Rename the ferry",
      done({
        batch: batch([
          {
            name: "update_mission",
            ok: true,
            data: { ...mission(1), title: "Catch the ferry" },
          },
        ]),
      }),
    );
    expect(toast).toHaveBeenCalledWith("Catch the ferry saved", undo);
  });

  it("the notice names what changed, and Blip's words stand under the objective only", async () => {
    const hook = setup();
    const moved = { name: "update_mission", ok: true, data: mission(1) };
    const reply = "The first one is later now.";
    await run(hook, "Later", done({ reply, batch: batch([moved]) }));
    expect(toast).toHaveBeenCalledWith("Mission 1 saved", undo);
    expect(store.get(directorAtom).line).toBe(reply);

    await run(hook, "Both", done({ reply, batch: batch([moved, moved]) }));
    expect(toast).toHaveBeenLastCalledWith("Done", undo);
  });

  it.each([
    ["complete", "Mission 1 done", "Mission 1"],
    ["skip", "Mission 1 skipped", null],
    ["start_navigation", "Mission 1 started", null],
  ])(
    "%s by sentence says so as the card does, with the banner when it is finished",
    async (name, words, banner) => {
      store.set(completedTitleAtom, null);
      const event = { mission: idOf(1) };
      const data = name === "start_navigation" ? { event } : event;
      await run(
        setup(),
        "The first one",
        done({ reply: "Fine.", batch: batch([{ name, ok: true, data }]) }),
      );
      expect(toast).toHaveBeenCalledWith(words, undo);
      expect(store.get(completedTitleAtom)).toBe(banner);
    },
  );

  it("an area has no way back, so Blip's line says enough", async () => {
    const unlock = { name: "unlock_area", ok: true, data: [] };
    await run(
      setup(),
      "Unlock Lisbon",
      done({
        reply: "Unlocking Lisbon.",
        batch: { ...batch([unlock]), undo: null },
      }),
    );
    expect(toast).not.toHaveBeenCalled();
    expect(store.get(directorAtom).line).toBe("Unlocking Lisbon.");
  });

  it("a delete with no reply says what was deleted, with Undo", async () => {
    queryClient.setQueryData(queries.missions().queryKey, []);
    const hook = setup();
    await run(
      hook,
      "Delete it",
      done({
        batch: batch([{ name: "delete_mission", ok: true, data: null }]),
      }),
    );
    expect(toast).toHaveBeenCalledWith("Mission 1 deleted", undo);
  });

  it("sending the same week again says how many days it has, never 0", async () => {
    const day = { date: "2026-12-29" } as never;
    testState.missions = [
      mission(1, { overrides: [day, { date: "2026-12-30" } as never] }),
    ];
    const hook = setup();
    const same = {
      name: "set_days",
      ok: true,
      data: {
        ...mission(1),
        overrides: [day, { date: "2026-12-30" } as never],
      },
    } as never;
    await run(hook, "The same week", done({ batch: batch([same]) }));
    expect(toast).toHaveBeenCalledWith("Mission 1: 2 days set.", undo);
  });
});
