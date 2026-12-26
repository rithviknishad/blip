import { askDirector, type Outcome } from "@/ai/director";
import { idOf, mission } from "@/ai/testWorld";
import { barTextAtom, hiddenKindsAtom, showOnMapAtom } from "@/atoms/hud";
import { CommandError, dispatch, type BatchResult } from "@/commands";
import {
  directorAtom,
  firstOfNextMonth,
  resetDirector,
  useDirector,
} from "@/components/Director/useDirector";
import { toastWithUndo } from "@/lib/undoToast";
import { act, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("@/ai/director", () => ({ askDirector: vi.fn() }));
vi.mock("@/lib/undoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("@/commands", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  dispatch: vi.fn(),
}));
vi.mock("@/world/useWorld", async () => {
  const { world } = await import("@/ai/testWorld");
  return { useWorld: () => world({ missions: [mission(1)] }) };
});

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
  resetDirector();
  store.set(hiddenKindsAtom, []);
  store.set(showOnMapAtom, null);
  store.set(barTextAtom, null);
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
    expect(toast).toHaveBeenCalledWith("Catch the ferry: 1 days set.", undo);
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
    expect(toast).toHaveBeenCalledWith("The place is not there.", undo);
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
