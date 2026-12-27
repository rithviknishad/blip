import { askDirector, type Answer, type Outcome } from "@/ai/director";
import { planAtom } from "@/ai/replan/confirmPlan";
import { mission, place, world as worldOf } from "@/ai/testWorld";
import { confirmAtom } from "@/atoms/confirm";
import { barTextAtom, showOnMapAtom } from "@/atoms/hud";
import type { BatchResult, ConfirmRequest, ValidCommand } from "@/commands";
import { CommandBar } from "@/components/Director/CommandBar";
import {
  directorAtom,
  forgetDirector,
} from "@/components/Director/useDirector";
import { toastWithUndo } from "@/lib/undoToast";
import { db } from "@/mocks/server";
import voiceApi from "@/types/voice/voiceApi";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import { Conversation } from "@/voice/conversation/Conversation";
import { prepareEars } from "@/voice/conversation/ears";
import { voiceAtom } from "@/voice/conversation/voiceAtom";
import { FakeSpeechToText } from "@/voice/providers/fake";
import {
  VoiceError,
  type SpeechToText,
  type SpeechToTextHandlers,
} from "@/voice/types";
import type { World } from "@/world/types";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** My mouth: what the service hears of it, word by word. */
class Mouth implements SpeechToText {
  handlers: SpeechToTextHandlers | null = null;
  session: unknown = null;
  opened = 0;
  refuse: VoiceError | null = null;
  finished = "";

  async start(session: unknown, handlers: SpeechToTextHandlers) {
    this.opened += 1;
    this.session = session;
    this.finished = "";
    if (this.refuse) throw this.refuse;
    this.handlers = handlers;
  }
  async stop() {}
  cancel() {
    this.handlers = null;
  }
  get open() {
    return this.handlers !== null;
  }
}

const app = vi.hoisted(() => ({
  world: null as unknown as World,
  path: "/",
  navigate: vi.fn(),
  ears: null as unknown as SpeechToText,
  provider: "fake",
  session: vi.fn(),
  speak: vi.fn(),
  sounds: [] as (() => void)[],
  letSleep: vi.fn(),
  real: false,
}));

vi.mock("@/world/useWorld", () => ({ useWorld: () => app.world }));
vi.mock("@tanstack/react-router", () => ({
  Link: () => null,
  useNavigate: () => app.navigate,
  useRouterState: ({ select }: { select: (state: object) => unknown }) =>
    select({ location: { pathname: app.path } }),
}));
vi.mock("@/lib/undoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("@/ai/director", async (load) => ({
  ...(await load<object>()),
  askDirector: vi.fn(),
}));
vi.mock("@/voice/providers", () => ({
  USUAL_PROVIDER: "fake",
  loadSpeechToText: async () => app.ears,
}));
vi.mock("@/voice/audio", async (load) => ({
  ...(await load<object>()),
  keepAwake: async () => app.letSleep,
  /** A sound lasts until the test ends it. */
  createPlayer: () => {
    let end: (() => void) | null = null;
    return {
      unlock: vi.fn(),
      play: (sound: Blob & { text: string }) =>
        new Promise<void>((resolve) => {
          app.sounds.push(resolve);
          end = resolve;
          said.push(sound.text);
        }),
      stop: () => end?.(),
    };
  },
}));
vi.mock("@/Utils/request/query", async (load) => {
  const actual = await load<{ default: CallableFunction }>();
  const query = actual.default;
  const fake = (route: { path: string }, options: { body?: object }) => {
    if (route.path === "/api/v1/voice/session/") return app.session;
    if (route.path === "/api/v1/voice/speak/")
      return () => app.speak(options.body);
    return query(route, options);
  };
  return { ...actual, default: Object.assign(fake, query) };
});

const store = getDefaultStore();
const ask = vi.mocked(askDirector);
const toast = vi.mocked(toastWithUndo);
/** The lines that were played, and those that were asked for. */
const said: string[] = [];
let ear: Mouth;

const done = (reply = "", batch: Partial<BatchResult> | null = null): Outcome =>
  ({ type: "done", reply, mission_id: null, batch }) as Outcome;
const question = (...labels: string[]): Outcome => ({
  type: "question",
  question: "Where does it go?",
  answers: labels.map((label) => ({
    label,
    tap: { type: "say", text: label },
  })),
});
const failed = (
  reason: Extract<Outcome, { type: "failed" }>["reason"],
): Outcome => ({ type: "failed", reason, error: null, undo: null });

/** The director answers this, the way the real one does. `ms` is how long it thinks. */
function answers(outcome: Outcome, ms = 0, asks?: ValidCommand[]) {
  ask.mockImplementationOnce(async ({ signal, mayRun, confirm }) => {
    const stopped = new Promise<"stopped">((resolve) =>
      signal!.addEventListener("abort", () => resolve("stopped")),
    );
    const thought = new Promise<"thought">((resolve) =>
      ms ? setTimeout(() => resolve("thought"), ms) : resolve("thought"),
    );
    if ((await Promise.race([stopped, thought])) === "stopped")
      return { type: "cancelled" };
    const line =
      outcome.type === "question"
        ? outcome.question
        : outcome.type === "done"
          ? outcome.reply
          : "";
    if (!(await mayRun!(line))) return { type: "cancelled" };
    run(line);
    if (asks) {
      const request: ConfirmRequest = { commands: asks, source: "voice" };
      if (!(await confirm!(request))) return { type: "declined" };
    }
    return outcome;
  });
}

/** The commands of an answer run. */
const run = vi.fn();
const flush = () =>
  act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** I am in the middle of a sentence. */
const begin = (words: string) =>
  act(async () => ear.handlers!.onPartial(`${ear.finished} ${words}`.trim()));
/** I have finished a sentence. */
const finish = async (words: string) => {
  await act(async () => {
    ear.finished = `${ear.finished} ${words}`.trim();
    ear.handlers!.onFinal(words);
  });
  await flush();
};
const talkTo = async (words: string) => {
  await begin(words);
  await finish(words);
};
const endSound = async () => {
  await act(async () => app.sounds.splice(0).forEach((end) => end()));
  await flush();
};
const loud = (chunks: number, level = 0.6) =>
  act(async () => {
    for (let i = 0; i < chunks; i++) ear.handlers!.onLevel!(level);
  });

const view = () => store.get(voiceAtom);
const button = (name: string) => screen.getByRole("button", { name });
const tapMic = async () => {
  fireEvent.click(button("Talk to Blip"));
  await flush();
};
const texts = () => ask.mock.calls.map(([{ text }]) => text);

const status = (patch: object = {}) =>
  queryClient.setQueryData(queries.aiStatus().queryKey, {
    text: "ready",
    stt: "ready",
    tts: "ready",
    spent_this_month: 0,
    monthly_limit: 10,
    ...patch,
  });

function open() {
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <CommandBar />
      <Conversation />
    </QueryClientProvider>
  );
  const { rerender, unmount } = render(tree());
  return { redraw: () => rerender(tree()), unmount };
}

/** The screen, the adapter loaded, and one tap. */
async function start() {
  const page = open();
  await flush();
  await tapMic();
  return page;
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "performance",
    ],
  });
  startSession({
    access: `mock-access.${Date.now() + 3_600_000}.a`,
    refresh: "mock-refresh.a",
  });
  forgetDirector();
  // One adapter for all tests, because it is loaded once.
  ear ??= new Mouth();
  Object.assign(ear, { handlers: null, opened: 0, refuse: null });
  app.ears = ear;
  await prepareEars();
  app.world = worldOf({
    missions: [mission(1), mission(2)],
    places: [place()],
  });
  app.path = "/";
  app.navigate.mockReset();
  app.letSleep.mockReset();
  app.sounds.length = 0;
  said.length = 0;
  app.session.mockReset().mockImplementation(async () => ({
    provider: app.provider,
    token: "t",
    max_seconds: 180,
    options: {},
  }));
  app.speak
    .mockReset()
    .mockImplementation(async ({ text }: { text: string }) => ({ text }));
  ask.mockReset().mockResolvedValue(done());
  toast.mockReset();
  run.mockReset();
  store.set(barTextAtom, null);
  store.set(showOnMapAtom, null);
  status();
});

afterEach(() => {
  act(() => endSession());
  store.get(planAtom)?.answer(false);
  store.get(confirmAtom)?.answer(false);
});

describe("one tap", () => {
  it("opens the microphone in the tap itself, before the session is there", async () => {
    let arrive: (value: unknown) => void = () => undefined;
    app.session.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    open();
    await flush();
    fireEvent.click(button("Talk to Blip"));
    // Nothing was awaited.
    expect(ear.opened).toBe(1);
    expect(app.session).toHaveBeenCalledTimes(1);
    expect(view().type).toBe("listening");
    await act(async () =>
      arrive({ provider: "fake", max_seconds: 180, token: "t", options: {} }),
    );
    await expect(ear.session).resolves.toMatchObject({ provider: "fake" });
    expect(ear.opened).toBe(1);
  });

  it("only gives me the field when there are no ears", async () => {
    status({ stt: "off" });
    open();
    await tapMic();
    expect(ear.opened).toBe(0);
    expect(view().type).toBe("closed");
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("closes the card of a mission, which would cover the map", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList);
    app.path = "/missions/1";
    await start();
    vi.mocked(window.matchMedia).mockRestore();
    expect(app.navigate).toHaveBeenCalledWith({ to: "/" });
  });

  it("starts the adapter that the session names when it is another one", async () => {
    app.provider = "another";
    const refusing = vi
      .spyOn(ear, "start")
      .mockImplementationOnce(async (session) => {
        await (session as Promise<unknown>).catch((error: unknown) => {
          throw new VoiceError("network", error);
        });
      });
    await start();
    expect(refusing).toHaveBeenCalledTimes(2);
    expect(ear.open).toBe(true);
    expect(view().type).toBe("listening");
    app.provider = "fake";
    refusing.mockRestore();
  });
});

describe("a request", () => {
  it("shows my words, then what changed, and says the reply", async () => {
    answers(
      done("Parcel after 4 PM.", {
        results: [
          { name: "create_mission", ok: true, data: mission(3) } as never,
        ],
        undo: vi.fn(),
      }),
      1_000,
    );
    await start();
    await begin("Post the");
    expect(view()).toMatchObject({ type: "listening", words: "Post the" });
    await finish("Post the parcel");
    expect(view()).toEqual({ type: "thinking", words: "Post the parcel" });
    expect(ask.mock.calls[0]![0]).toMatchObject({
      text: "Post the parcel",
      source: "voice",
      earlier: [],
    });
    // The microphone stays open all the time.
    expect(ear.open).toBe(true);

    await pass(1_000);
    expect(store.get(showOnMapAtom)).toEqual([mission(3).id]);
    expect(toast).toHaveBeenCalledWith("On the map.", expect.any(Function));
    expect(view()).toEqual({ type: "speaking", line: "Parcel after 4 PM." });
    expect(said).toEqual(["Parcel after 4 PM."]);
    // The panel says it. The line under the objective does not.
    expect(store.get(directorAtom).line).toBeNull();

    await endSound();
    expect(view()).toEqual({ type: "answer", line: "Parcel after 4 PM." });
    expect(ear.open).toBe(true);
  });

  it("shows only the words since the last request", async () => {
    answers(done("One."));
    await start();
    await talkTo("Post the parcel");
    await begin("Water the");
    expect(view()).toMatchObject({ words: "Water the" });
    answers(done("Two."));
    await finish("Water the garden");
    expect(texts()).toEqual(["Post the parcel", "Water the garden"]);
  });

  it("works without a voice", async () => {
    status({ tts: "off" });
    answers(done("Parcel after 4 PM."));
    await start();
    await talkTo("Post the parcel");
    expect(app.speak).not.toHaveBeenCalled();
    expect(view()).toEqual({ type: "answer", line: "Parcel after 4 PM." });
  });

  it("goes on when the voice fails", async () => {
    app.speak.mockRejectedValue(new HTTPError(503, []));
    answers(done("Parcel after 4 PM."));
    await start();
    await talkTo("Post the parcel");
    expect(view()).toEqual({ type: "answer", line: "Parcel after 4 PM." });
  });

  it("'That's it' sends the words at once, and the finished sentence not again", async () => {
    await start();
    await begin("Post the parcel");
    answers(done("Done."), 500);
    fireEvent.click(button("That's it"));
    expect(view()).toEqual({ type: "thinking", words: "Post the parcel" });
    await finish("Post the parcel.");
    await pass(500);
    expect(texts()).toEqual(["Post the parcel"]);
    expect(view()).toMatchObject({ line: "Done." });
  });

  it("sends words that the service never finishes", async () => {
    await start();
    await begin("Post the parcel");
    await pass(1_500);
    expect(texts()).toEqual(["Post the parcel"]);
  });

  it("shows the list, and closes", async () => {
    answers({ type: "list", kind: "chore" });
    await start();
    await talkTo("Show me my chores");
    expect(app.navigate).toHaveBeenCalledWith({ to: "/missions" });
    expect(view().type).toBe("closed");
    expect(ear.open).toBe(false);
  });

  it("offers to take back several changes with a short word", async () => {
    const undo = vi.fn();
    const changed = { name: "update_mission", ok: true, data: mission(1) };
    answers(
      done("An hour later.", { results: [changed, changed] as never, undo }),
    );
    await start();
    await talkTo("Move everything");
    expect(toast).toHaveBeenCalledWith("Done", undo);
    expect(store.get(directorAtom).line).toBeNull();
  });
});

describe("saving time", () => {
  it("asks as soon as the words stop changing, and uses that answer", async () => {
    answers(done("Parcel after 4 PM."), 1_000);
    await start();
    await begin("Post the parcel");
    await pass(200);
    expect(texts()).toEqual(["Post the parcel"]);
    expect(view().type).toBe("listening");
    await pass(300);
    // The service writes the finished sentence with its signs.
    await finish("Post the parcel.");
    expect(view().type).toBe("thinking");
    // 1 second after the words stopped, and not after the sentence was finished.
    await pass(700);
    expect(texts()).toHaveLength(1);
    expect(view()).toMatchObject({ line: "Parcel after 4 PM." });
  });

  it("changes nothing before the sentence is finished", async () => {
    answers(done("Parcel after 4 PM.", { results: [], undo: vi.fn() }));
    await start();
    await begin("Post the parcel");
    await pass(1_000);
    expect(texts()).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
    expect(view()).toMatchObject({ type: "listening" });
    await finish("Post the parcel");
    expect(run).toHaveBeenCalledExactlyOnceWith("Parcel after 4 PM.");
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("drops an early answer when the sentence goes on, and asks early twice at most", async () => {
    answers(done("Wrong."));
    answers(done("Wrong too."));
    answers(done("Right."));
    await start();
    await begin("Delete");
    await pass(300);
    await begin("Delete the");
    await pass(300);
    await begin("Delete the note");
    await pass(300);
    expect(texts()).toEqual(["Delete", "Delete the"]);
    await finish("Delete the note");
    expect(texts()).toEqual(["Delete", "Delete the", "Delete the note"]);
    expect(said).toEqual(["Right."]);
    expect(run).toHaveBeenCalledExactlyOnceWith("Right.");
  });

  it("asks for the voice while the change is being saved, and says it after", async () => {
    let saved: () => void = () => undefined;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("Parcel after 4 PM. Friday stays as it is.");
      await new Promise<void>((resolve) => (saved = resolve));
      return done("Parcel after 4 PM. Friday stays as it is.");
    });
    await start();
    await talkTo("Post the parcel");
    // The first sentence is asked for alone, so that it is there sooner.
    expect(app.speak.mock.calls).toEqual([
      [{ text: "Parcel after 4 PM." }],
      [{ text: "Friday stays as it is." }],
    ]);
    expect(said).toEqual([]);
    await act(async () => saved());
    await flush();
    expect(said).toEqual(["Parcel after 4 PM."]);
    await endSound();
    expect(said).toEqual(["Parcel after 4 PM.", "Friday stays as it is."]);
  });
});

describe("I go on talking", () => {
  it("while Blip thinks: both parts are one request", async () => {
    answers(done("Half."), 1_000);
    await start();
    await talkTo("Post the parcel");
    await begin("after");
    expect(view()).toMatchObject({
      type: "listening",
      words: "Post the parcel after",
    });
    answers(done("Parcel after 4 PM."));
    await finish("after four");
    expect(texts()).toEqual(["Post the parcel", "Post the parcel after four"]);
    await pass(2_000);
    expect(said).toEqual(["Parcel after 4 PM."]);
  });

  it("while the changes are saved: it is the next request", async () => {
    let saved: () => void = () => undefined;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("One.");
      await new Promise<void>((resolve) => (saved = resolve));
      return done("One.", { results: [], undo: vi.fn() });
    });
    answers(done("Two."));
    await start();
    await talkTo("Post the parcel");
    await talkTo("Water the garden");
    expect(texts()).toHaveLength(1);
    await act(async () => saved());
    await pass(100);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual(["Post the parcel", "Water the garden"]);
    expect(said).toEqual(["Two."]);
  });

  it("while Blip talks: the voice stops at the first loud sound", async () => {
    answers(done("A long story."));
    await start();
    await talkTo("Tell me");
    expect(view().type).toBe("speaking");
    await loud(2);
    await loud(1, 0);
    expect(view().type).toBe("speaking"); // a cough
    await loud(3);
    expect(view()).toMatchObject({ type: "listening", words: "" });
    answers(done("At 6:40."));
    await talkTo("When is the ferry");
    expect(texts()).toEqual(["Tell me", "When is the ferry"]);
  });

  it("the noise around me does not stop Blip", async () => {
    answers(done("A long story."), 2_000);
    await start();
    await talkTo("Tell me");
    await loud(20, 0.2);
    await pass(2_000);
    await loud(10, 0.25);
    expect(view().type).toBe("speaking");
    await loud(3, 0.7);
    expect(view().type).toBe("listening");
  });

  it("Blip does not listen to itself", async () => {
    answers(done("The ferry leaves at 6:40."));
    await start();
    await talkTo("Tell me");
    await begin("the ferry");
    await finish("The ferry leaves.");
    expect(view().type).toBe("speaking");
    await endSound();
    await finish("at 6:40");
    expect(view().type).toBe("answer");
    expect(texts()).toHaveLength(1);
  });

  it("a tap stops the voice too", async () => {
    answers(done("A long story."));
    await start();
    await talkTo("Tell me");
    fireEvent.click(button("Blip is talking. Tap to interrupt."));
    await flush();
    expect(view()).toMatchObject({ type: "listening" });
    expect(ear.open).toBe(true);
  });
});

describe("a question", () => {
  it("is said and shown, and my next words answer it", async () => {
    answers(question("Garden", "Gallery"));
    await start();
    await talkTo("Return the ladder");
    expect(view()).toMatchObject({
      type: "question",
      line: "Where does it go?",
    });
    expect(said).toEqual(["Where does it go?"]);
    await endSound();
    // It waits as long as I need.
    await pass(30_000);
    expect(view().type).toBe("question");
    answers(done("Ladder to the garden."));
    await talkTo("Somewhere near the harbour");
    expect(ask.mock.calls[1]![0]).toMatchObject({
      text: "Somewhere near the harbour",
      earlier: [{ text: "Return the ladder", question: "Where does it go?" }],
    });
    // Settled: the next request starts from nothing.
    answers(done("Yes."));
    await talkTo("Post the parcel");
    expect(ask.mock.calls[2]![0].earlier).toEqual([]);
  });

  it("a tap answers it, and stops the voice", async () => {
    answers(question("Garden", "Gallery"));
    await start();
    await talkTo("Return the ladder");
    answers(done("Ladder to the garden."));
    fireEvent.click(button("Garden"));
    await flush();
    expect(texts()).toEqual(["Return the ladder", "Garden"]);
    expect(said).toEqual(["Where does it go?", "Ladder to the garden."]);
  });

  it("keeps the last 3 turns", async () => {
    await start();
    for (const words of ["one", "two", "three", "four"]) {
      answers(question());
      await talkTo(words);
    }
    answers(done());
    await talkTo("five");
    expect(ask.mock.calls[4]![0].earlier.map(({ text }) => text)).toEqual([
      "two",
      "three",
      "four",
    ]);
  });

  it("that was asked in writing can be answered aloud", async () => {
    const earlier = [{ text: "Return the ladder", question: "Where?" }];
    store.set(directorAtom, {
      phase: "question",
      text: "",
      line: "Where?",
      earlier,
      answers: [],
    });
    await start();
    await talkTo("To the shed");
    expect(ask.mock.calls[0]![0]).toMatchObject({ earlier });
    expect(store.get(directorAtom).phase).toBe("idle");
  });

  const found: Answer[] = [
    {
      label: "Harbour gallery, Old town",
      tap: {
        type: "save_place",
        result: {
          name: "Harbour gallery",
          address: "Old town",
          latitude: 1,
          longitude: 1,
          category: "culture",
          osm_id: "node/6",
        },
      },
    },
    { label: "Drop a pin", tap: { type: "drop_pin" } },
    {
      label: "Nowhere special",
      tap: { type: "say", text: "Nowhere special" },
    },
  ];

  it("a place that was found can be named: it is saved, and then it is known", async () => {
    vi.useRealTimers();
    // The search remembers its results, and only those can be saved.
    const { dispatch } = await import("@/commands");
    const search = await dispatch("find_place", { query: "gallery" });
    if (!search.ok) throw search.error;
    const [result] = search.data;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("Where is it?");
      return {
        type: "question",
        question: "Where is it?",
        answers: [
          { label: result!.name, tap: { type: "save_place", result: result! } },
          ...found.slice(1),
        ],
      };
    });
    open();
    await act(async () => fireEvent.click(button("Talk to Blip")));
    const settle = (words: string) =>
      act(async () => {
        ear.handlers!.onFinal(words);
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    await settle("See the show");
    await settle("The gallery please");
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    const second = ask.mock.calls[1]![0];
    expect(second.text).toBe(result!.name);
    expect(second.earlier).toHaveLength(1);
    // The director can only use a place that is in the world it is given.
    expect(second.world.places).toHaveLength(2);
    expect(db.state.events.at(-1)!.event).toMatchObject({
      verb: "created",
      source: "voice",
    });
    expect(toast).toHaveBeenCalledWith(
      `${result!.name} saved`,
      expect.any(Function),
    );
  });

  it("'Drop a pin' opens the form, with my words in the bar", async () => {
    answers({ type: "question", question: "Where is it?", answers: found });
    await start();
    await talkTo("See the show");
    await talkTo("Drop a pin");
    expect(app.navigate).toHaveBeenCalledWith({ to: "/places/new" });
    expect(screen.getByRole("textbox", { hidden: true })).toHaveValue(
      "See the show",
    );
    expect(view().type).toBe("closed");
  });
});

describe("a yes", () => {
  const remove: ValidCommand[] = [
    { name: "delete_mission", args: { mission_id: mission(1).id } },
  ];
  const move = (n: number): ValidCommand =>
    ({
      name: "update_mission",
      args: {
        mission_id: mission(n).id,
        window_start: "16:00",
        window_end: "17:00",
      },
    }) as ValidCommand;

  it("is asked for in the panel, and a tap gives it", async () => {
    answers(done("Gone."), 0, remove);
    await start();
    await talkTo("Delete the first one");
    expect(view()).toMatchObject({
      type: "question",
      line: 'Delete "Mission 1"?',
    });
    expect(said).toEqual(['Delete "Mission 1"?']);
    expect(store.get(confirmAtom)).toBeNull();
    fireEvent.click(button("Yes, delete"));
    await flush();
    expect(view()).toMatchObject({ line: "Gone." });
  });

  it("a no leaves everything, and Blip listens again", async () => {
    answers(done("Gone."), 0, remove);
    await start();
    await talkTo("Delete the first one");
    fireEvent.click(button("No"));
    await flush();
    expect(view()).toMatchObject({ type: "listening", words: "" });
    expect(said).not.toContain("Gone.");
    expect(texts()).toHaveLength(1);
  });

  it("other words are a no, and then a new request", async () => {
    answers(done("Gone."), 0, remove);
    await start();
    await talkTo("Delete the first one");
    answers(done("At 6:40."));
    await talkTo("Yes but when is the ferry");
    await pass(100);
    expect(ask.mock.calls[1]![0]).toMatchObject({
      text: "Yes but when is the ferry",
      earlier: [],
    });
    expect(said).toEqual(['Delete "Mission 1"?', "At 6:40."]);
  });

  it("to a plan is given on its card, and the panel does not ask as well", async () => {
    answers(done("Both moved."), 0, [move(1), move(2)]);
    await start();
    await talkTo("Move everything");
    expect(store.get(planAtom)).not.toBeNull();
    expect(view()).toMatchObject({ type: "listening", words: "" });
    expect(said).toEqual(["Change 2 missions?"]);
    await endSound();
    // It waits.
    await pass(30_000);
    expect(store.get(planAtom)).not.toBeNull();
    await talkTo("അതെ");
    expect(store.get(planAtom)).toBeNull();
    expect(said.at(-1)).toBe("Both moved.");
  });

  it("to a mix of changes is given in the dialog that names them", async () => {
    answers(done("All done."), 0, [...remove, move(2)]);
    await start();
    await talkTo("Delete one and move two");
    expect(store.get(confirmAtom)?.commands).toHaveLength(2);
    expect(said).toEqual(["Change 2 missions?"]);
    await act(async () => store.get(confirmAtom)!.answer(true));
    await flush();
    expect(view()).toMatchObject({ line: "All done." });
  });

  it("closing the panel is a no", async () => {
    let answer: boolean | undefined;
    ask.mockImplementationOnce(async ({ mayRun, confirm }) => {
      await mayRun!("Gone.");
      answer = await confirm!({ commands: remove, source: "voice" });
      return { type: "declined" };
    });
    await start();
    await talkTo("Delete the first one");
    fireEvent.click(button("Close"));
    await flush();
    expect(answer).toBe(false);
    expect(view().type).toBe("closed");
  });
});

describe("no delete runs without a yes", () => {
  const PARCEL = "20000000-0000-4000-8000-000000000004";
  const REPLIES = [
    "No",
    "Nope",
    "No, keep it",
    "Yes, but not that one",
    "Yes and no",
    "Yes or no",
    "Yesterday",
    "Not yes",
    "Okay wait",
    "Delete the other one",
    "Delete",
    "Hmm",
    "Maybe",
    "What",
    "Post the parcel",
    "Sure about that",
    "Never mind",
    "വേണ്ട",
    "അല്ല",
    "അതെ പക്ഷേ വേണ്ട",
    "എന്ത്",
    "...",
  ];

  /** The real director, dispatcher and requests, on the mock server. */
  async function deleteThen(reply: string) {
    vi.useRealTimers();
    const real = await vi.importActual<{ askDirector: typeof askDirector }>(
      "@/ai/director",
    );
    ask.mockImplementation(real.askDirector);
    const answer = (patch: object) => ({
      status: 200,
      body: {
        commands: [],
        reply: "Something else.",
        question: null,
        options: [],
        mission_id: null,
        ...patch,
      },
    });
    const args = { mission_id: PARCEL };
    sessionStorage.setItem(
      "blip.mock.ai.command",
      JSON.stringify([
        answer({ commands: [{ name: "delete_mission", args }] }),
        answer({}),
      ]),
    );
    open();
    await act(async () => fireEvent.click(button("Talk to Blip")));
    await act(async () => ear.handlers!.onFinal("Delete the parcel"));
    await vi.waitFor(() => expect(view().type).toBe("question"));
    await act(async () => ear.handlers!.onFinal(reply));
    await vi.waitFor(() =>
      expect(["listening", "speaking", "answer", "question"]).toContain(
        view().type,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 80)));
    return db.state.missions.some(({ id }) => id === PARCEL);
  }

  it.each(REPLIES)("%s", async (reply) => {
    expect(await deleteThen(reply)).toBe(true);
    expect(db.state.events).toHaveLength(0);
  });

  it.each(["Yes.", "yes please", "Go ahead!", "അതെ", "ശരി."])(
    "but it does after %s",
    async (reply) => {
      expect(await deleteThen(reply)).toBe(false);
      expect(db.state.events.at(-1)!.event).toMatchObject({
        verb: "deleted",
        source: "voice",
      });
    },
  );
});

describe("the end", () => {
  it("6 seconds without a word at the start", async () => {
    await start();
    await pass(5_900);
    expect(view().type).toBe("listening");
    await pass(200);
    expect(view().type).toBe("silent");
    expect(ear.open).toBe(false);
    await act(async () => fireEvent.click(button("Try again")));
    expect(view().type).toBe("listening");
    expect(ear.open).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("8 seconds without a word after an answer, counted from its last word", async () => {
    answers(done("Parcel after 4 PM."));
    await start();
    await talkTo("Post the parcel");
    await pass(20_000);
    expect(view().type).toBe("speaking");
    await endSound();
    await pass(7_900);
    expect(view().type).toBe("answer");
    await pass(200);
    expect(view().type).toBe("closed");
    expect(ear.open).toBe(false);
    expect(app.letSleep).toHaveBeenCalledTimes(1);
  });

  it("the page is hidden: the microphone closes, and my words are in the bar", async () => {
    await start();
    await begin("Post the parcel");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    hidden.mockRestore();
    expect(ear.open).toBe(false);
    expect(view().type).toBe("closed");
    expect(screen.getByRole("textbox")).toHaveValue("Post the parcel");
    expect(ask).not.toHaveBeenCalled();
  });

  it.each(["Stop", "Escape", "leaving the map"])("%s", async (how) => {
    const { unmount } = await start();
    if (how === "Stop") fireEvent.click(button("Stop"));
    else if (how === "Escape") fireEvent.keyDown(document.body, { key: how });
    else unmount();
    expect(ear.open).toBe(false);
    expect(view().type).toBe("closed");
  });

  it("before the session is there: it is not waited for", async () => {
    app.session.mockReturnValue(new Promise(() => undefined));
    await start();
    fireEvent.click(button("Stop"));
    const [{ signal }] = app.session.mock.calls[0] as [{ signal: AbortSignal }];
    expect(signal.aborted).toBe(true);
    expect(ear.open).toBe(false);
  });

  it("the time limit, when nothing is going on", async () => {
    answers(question("Garden"));
    await start();
    await talkTo("Return the ladder");
    await endSound();
    await pass(180_000);
    expect(ear.open).toBe(false);
    expect(view().type).toBe("closed");
  });

  it("the time limit while Blip thinks: I still get the answer", async () => {
    status({ tts: "off" });
    await start();
    // Three minutes, with something to say every 7 seconds.
    for (let second = 0; second < 178; second += 7) {
      answers(done("Fine."));
      await finish(`Request at ${second}`);
      await pass(second < 175 ? 7_000 : 3_000);
    }
    answers(done("Parcel after 4 PM."), 4_000);
    await talkTo("Post the parcel");
    await pass(2_000);
    expect(ear.open).toBe(false);
    expect(view().type).toBe("thinking");
    await pass(2_000);
    expect(view()).toEqual({ type: "answer", line: "Parcel after 4 PM." });
    await pass(8_100);
    expect(view().type).toBe("closed");
  });

  it("signed out: nothing is left, and a late answer is dropped", async () => {
    let answer: (value: Outcome) => void = () => undefined;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("Late.");
      return new Promise((resolve) => (answer = resolve));
    });
    await start();
    await talkTo("Post the parcel");
    act(() => endSession());
    expect(ear.open).toBe(false);
    expect(view().type).toBe("closed");
    await act(async () => answer(done("Late.", { results: [], undo: null })));
    expect(toast).not.toHaveBeenCalled();
    expect(store.get(barTextAtom)).toBeNull();
  });

  it("closed too late to stop a change: the notice still offers Undo", async () => {
    let saved: (value: Outcome) => void = () => undefined;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("Moved.");
      return new Promise((resolve) => (saved = resolve));
    });
    await start();
    await talkTo("Move the parcel");
    fireEvent.click(button("Close"));
    const undo = vi.fn();
    await act(async () => saved(done("Moved.", { results: [], undo })));
    expect(toast).toHaveBeenCalledWith("Moved.", undo);
    expect(view().type).toBe("closed");
  });
});

describe("a failure", () => {
  const bar = () => screen.getByRole("textbox", { hidden: true });

  it.each([
    [new VoiceError("permission_denied"), "permission_denied"],
    [new VoiceError("no_microphone"), "no_microphone"],
  ])("of the microphone: %s", async (error, code) => {
    ear.refuse = error;
    await start();
    expect(view()).toEqual({ type: "error", code });
  });

  it.each([
    [new HTTPError(503, []), { type: "error", code: "provider" }],
    [new NetworkError(new Error()), { type: "offline" }],
  ])("of the session: %s", async (error, state) => {
    app.session.mockRejectedValue(error);
    await start();
    expect(view()).toEqual(state);
    expect(ear.open).toBe(false);
  });

  it("of the connection, in the middle of a sentence", async () => {
    await start();
    await begin("Post the parcel");
    await act(async () => ear.handlers!.onError(new VoiceError("network")));
    expect(view()).toEqual({ type: "offline" });
    expect(bar()).toHaveValue("Post the parcel");
  });

  it("of the connection, while Blip thinks: I still get the answer", async () => {
    answers(done("Parcel after 4 PM."), 1_000);
    await start();
    await talkTo("Post the parcel");
    await act(async () => ear.handlers!.onError(new VoiceError("network")));
    await pass(1_000);
    expect(view()).toMatchObject({ line: "Parcel after 4 PM." });
  });

  it("of the director: the words are in the bar, and 'Try again' sends them", async () => {
    answers(failed("unavailable"));
    await start();
    await talkTo("Post the parcel");
    expect(view()).toEqual({ type: "error", code: "provider" });
    expect(bar()).toHaveValue("Post the parcel");
    expect(ear.open).toBe(false);

    answers(done("Parcel after 4 PM."));
    fireEvent.click(button("Try again"));
    await flush();
    expect(texts()).toEqual(["Post the parcel", "Post the parcel"]);
    expect(view()).toMatchObject({ line: "Parcel after 4 PM." });
    expect(bar()).toHaveValue("");
    expect(ear.open).toBe(true);
  });

  it("closed after a failure: the next tap does not send the old words", async () => {
    answers(failed("unavailable"));
    await start();
    await talkTo("Post the parcel");
    fireEvent.click(button("Type instead"));
    expect(bar()).toHaveValue("Post the parcel");
    await tapMic();
    expect(texts()).toHaveLength(1);
    expect(view()).toMatchObject({ type: "listening", words: "" });
  });

  it("without a connection", async () => {
    answers(failed("offline"));
    await start();
    await talkTo("Post the parcel");
    expect(view()).toEqual({ type: "offline" });
    expect(bar()).toHaveValue("Post the parcel");
  });

  it("the director takes too long", async () => {
    answers(done("Too late."), 60_000);
    await start();
    await talkTo("Post the parcel");
    await pass(15_000);
    expect(view()).toEqual({ type: "error", code: "provider" });
    expect(bar()).toHaveValue("Post the parcel");
  });

  it("Malayalam words are not put into the bar", async () => {
    answers(failed("unavailable"));
    await start();
    await talkTo("പാഴ്സൽ അയക്കണം");
    expect(bar()).toHaveValue("");
    expect(document.body.textContent).not.toMatch(/\p{Script=Malayalam}/u);
    fireEvent.click(button("Try again"));
    await flush();
    expect(texts()).toEqual(["പാഴ്സൽ അയക്കണം", "പാഴ്സൽ അയക്കണം"]);
  });

  it.each([
    ["limit", /budget is used up/],
    ["commands", /didn't go through/],
  ] as const)("of a request, %s: Blip says why", async (reason, text) => {
    answers(failed(reason));
    await start();
    await talkTo("Post the parcel");
    expect(view()).toMatchObject({
      type: "speaking",
      line: expect.stringMatching(text),
    });
    expect(said).toHaveLength(1);
    expect(bar()).toHaveValue("Post the parcel");
  });

  it("while I go on talking, Blip does not talk over me", async () => {
    let refuse: (value: Outcome) => void = () => undefined;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("");
      return new Promise((resolve) => (refuse = resolve));
    });
    await start();
    await talkTo("Post the parcel");
    await begin("And water the");
    await act(async () => refuse(failed("commands")));
    expect(said).toEqual([]);
    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(/go through/),
      null,
      "failed",
    );
    expect(view()).toMatchObject({ type: "listening", words: "And water the" });
  });

  it("half done: the notice offers to take that back", async () => {
    const undo = vi.fn();
    answers({ type: "failed", reason: "commands", error: null, undo });
    await start();
    await talkTo("Post the parcel and pick up another");
    expect(toast).toHaveBeenCalledWith(expect.any(String), undo, "failed");
  });
});

it("a whole conversation with the fake that says its words by itself", async () => {
  // The hand of this test would be in the way.
  const speech = new FakeSpeechToText();
  const byHand = vi
    .spyOn(ear, "start")
    .mockImplementation((session, handlers) =>
      speech.start(session as never, handlers),
    );
  sessionStorage.setItem(
    "blip.mock.voice",
    JSON.stringify(["Return the ladder", "The garden", "Thanks a lot"]),
  );
  answers(question("The garden", "The gallery"));
  answers(done("Ladder to the garden."));
  answers(done("Any time."));
  await start();
  await pass(4_000);
  expect(texts()).toEqual(["Return the ladder", "The garden", "Thanks a lot"]);
  expect(view()).toMatchObject({ line: "Any time." });
  speech.cancel();
  byHand.mockRestore();
});

it("the routes have the addresses that these tests answer", () => {
  expect(voiceApi.session.path).toBe("/api/v1/voice/session/");
  expect(voiceApi.speak.path).toBe("/api/v1/voice/speak/");
});
