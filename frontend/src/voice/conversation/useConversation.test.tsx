import { askDirector, type Answer, type Outcome } from "@/ai/director";
import { foundAtom, openFoundAtom, type Found } from "@/ai/nearby/state";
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
import {
  VoiceError,
  type SpeechToText,
  type SpeechToTextHandlers,
} from "@/voice/types";
import type { World } from "@/world/types";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The ears of Blip, as the test plays them. */
class Ears implements SpeechToText {
  handlers: SpeechToTextHandlers | null = null;
  session: unknown = null;
  opened = 0;
  refuse: VoiceError | null = null;
  /** The microphone takes time, until the test turns it on. */
  slow = false;
  /** The final text, when it is not what was on the screen. */
  final: string | null = null;
  /** The final text is on its way, until the test sends it. */
  arrive: (() => void) | null = null;
  late = false;
  private words = "";

  async start(session: unknown, handlers: SpeechToTextHandlers) {
    this.opened += 1;
    this.session = session;
    this.words = "";
    this.final = null;
    if (this.refuse) throw this.refuse;
    this.handlers = handlers;
    if (!this.slow) handlers.onOpen();
  }
  hear(words: string) {
    this.words = words;
    this.handlers!.onPartial(words);
  }
  async finish() {
    this.handlers = null;
    if (this.late) await new Promise<void>((go) => (this.arrive = go));
    return this.final ?? this.words;
  }
  cancel() {
    this.handlers = null;
  }
  /** The microphone is mine. */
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
let ear: Ears;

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
        : outcome.type === "places"
          ? outcome.line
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

/** The microphone: the last one on the screen, because the panel lies over the bar. */
const mic = () =>
  screen.getAllByRole("button", { name: "Talk to Blip", hidden: true }).at(-1)!;
const finger = (type: "Down" | "Move" | "Up" | "Cancel", x = 0, y = 0) => {
  const at = {
    pointerId: 1,
    isPrimary: true,
    clientX: 300 + x,
    clientY: 700 + y,
  };
  if (type === "Down") fireEvent.pointerDown(mic(), { ...at, button: 0 });
  else fireEvent[`pointer${type}`](window, at);
};
const press = async () => {
  finger("Down");
  await flush();
};
/** Longer than a tap. */
const HOLD = 400;
const letGo = async () => {
  finger("Up");
  await flush();
};
/** The words so far, on the screen while I talk. */
const hear = (words: string) => act(async () => ear.hear(words));
/** One press: I hold it, talk and let go. */
const talkTo = async (words: string) => {
  await press();
  await pass(HOLD);
  await hear(words);
  await letGo();
};
const endSound = async () => {
  await act(async () => app.sounds.splice(0).forEach((end) => end()));
  await flush();
};
const view = () => store.get(voiceAtom);
const button = (name: string) => screen.getByRole("button", { name });
/** The one of the panel. The bar under it has one too. */
const send = () =>
  within(screen.getByRole("region")).getByRole("button", { name: "Send" });
const tapMic = async () => {
  finger("Down");
  await flush();
  await pass(100);
  await letGo();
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

/** The screen, with the adapter loaded. */
async function start() {
  const page = open();
  await flush();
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
  store.set(foundAtom, []);
  store.set(openFoundAtom, null);
  // One adapter for all tests, because it is loaded once.
  ear ??= new Ears();
  Object.assign(ear, {
    handlers: null,
    opened: 0,
    refuse: null,
    slow: false,
    late: false,
  });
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
    max_seconds: 90,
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

describe("I say when I begin and when I have finished", () => {
  it("hold, talk, let go: the microphone is on exactly that long", async () => {
    answers(done("Parcel after 4 PM."), 1_000);
    await start();
    expect(ear.open).toBe(false);
    await press();
    expect(ear.open).toBe(true);
    expect(view()).toMatchObject({ type: "listening", grip: "hold", on: true });
    await pass(HOLD);
    await hear("Post the parcel");
    expect(view()).toMatchObject({ words: "Post the parcel" });
    expect(ask).not.toHaveBeenCalled();
    await letGo();
    expect(ear.open).toBe(false);
    expect(view()).toEqual({ type: "thinking", words: "Post the parcel" });
    await pass(1_000);
    expect(texts()).toEqual(["Post the parcel"]);
    expect(said).toEqual(["Parcel after 4 PM."]);
    // And it does not open again by itself.
    await endSound();
    await pass(60_000);
    expect(ear.opened).toBe(1);
  });

  it("no pause and no noise sends anything, however long it takes", async () => {
    await start();
    await press();
    await hear("Post the parcel");
    await pass(30_000);
    await act(async () => {
      for (let i = 0; i < 50; i++) ear.handlers!.onLevel!(i % 2);
    });
    await hear("Post the parcel uh a bus goes by");
    await pass(30_000);
    expect(view()).toMatchObject({ type: "listening", grip: "hold" });
    expect(ask).not.toHaveBeenCalled();
    await letGo();
    expect(texts()).toEqual(["Post the parcel uh a bus goes by"]);
  });

  it("slide left and let go: it is thrown away", async () => {
    await start();
    await press();
    await pass(HOLD);
    await hear("Post the parcel");
    finger("Move", -70);
    expect(view()).toMatchObject({ grip: "hold" });
    finger("Move", -90);
    expect(view()).toMatchObject({ grip: "drop" });
    await letGo();
    expect(view().type).toBe("closed");
    expect(ear.open).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    // Thrown away is not lost: it does not come back in the bar either.
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("slide left and back: it is sent after all", async () => {
    await start();
    await press();
    await pass(HOLD);
    await hear("Post the parcel");
    finger("Move", -120);
    finger("Move", -10);
    await letGo();
    expect(texts()).toEqual(["Post the parcel"]);
  });

  it("slide up: it goes on without the finger, until I tap Send", async () => {
    await start();
    await press();
    await pass(HOLD);
    finger("Move", -10, -80);
    expect(view()).toMatchObject({ grip: "free" });
    await letGo();
    await hear("Post the parcel");
    await pass(20_000);
    expect(ear.open).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    fireEvent.click(send());
    await flush();
    expect(ear.open).toBe(false);
    expect(texts()).toEqual(["Post the parcel"]);
  });

  it("a tap: the same from the start, and the bin throws it away", async () => {
    await start();
    await tapMic();
    expect(view()).toMatchObject({ type: "listening", grip: "free" });
    expect(ear.open).toBe(true);
    await hear("Post the parcel");
    fireEvent.click(button("Throw away"));
    expect(view().type).toBe("closed");
    expect(ear.open).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it("a key or a screen reader: one click begins, and Send has the focus", async () => {
    await start();
    fireEvent.click(mic());
    await flush();
    expect(view()).toMatchObject({ type: "listening", grip: "free" });
    expect(send()).toHaveFocus();
  });

  it("the click at the end of a press is not another one", async () => {
    await start();
    const pressed = mic();
    await talkTo("Post the parcel");
    fireEvent.click(pressed, { detail: 1 });
    await flush();
    expect(ear.opened).toBe(1);
  });

  it("another finger, or another button of the mouse, does nothing", async () => {
    await start();
    fireEvent.pointerDown(mic(), { button: 2, isPrimary: true });
    fireEvent.pointerDown(mic(), { button: 0, isPrimary: false });
    expect(ear.opened).toBe(0);
    await press();
    await pass(HOLD);
    fireEvent.pointerUp(window, { pointerId: 2 });
    expect(view()).toMatchObject({ type: "listening", grip: "hold" });
  });

  it("the system takes the finger: it goes on, and I decide", async () => {
    await start();
    await press();
    await pass(HOLD);
    await hear("Post the parcel");
    finger("Cancel");
    expect(view()).toMatchObject({ grip: "free", words: "Post the parcel" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("let go before the microphone is on: it says how it works", async () => {
    ear.slow = true;
    await start();
    await press();
    expect(view()).toMatchObject({ type: "listening", on: false });
    expect(screen.getByText("One moment")).toBeInTheDocument();
    await pass(HOLD);
    await letGo();
    expect(view()).toEqual({ type: "silent", early: true });
    expect(ear.open).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it("let go without a word: nothing is asked", async () => {
    await start();
    await press();
    await pass(HOLD);
    await letGo();
    expect(view()).toEqual({ type: "silent", early: false });
    expect(ask).not.toHaveBeenCalled();
    await pass(8_000);
    expect(view().type).toBe("closed");
  });

  it("the longest time is over: it hears no more, and waits for me", async () => {
    await start();
    await press();
    await hear("Post the parcel");
    await pass(84_900);
    expect(view()).toMatchObject({ full: false });
    await pass(200);
    expect(ear.open).toBe(false);
    expect(view()).toMatchObject({ full: true, words: "Post the parcel" });
    await pass(60_000);
    expect(ask).not.toHaveBeenCalled();
    await letGo();
    expect(texts()).toEqual(["Post the parcel"]);
  });
});

describe("the press", () => {
  it("opens the microphone itself, before the session is there", async () => {
    let arrive: (value: unknown) => void = () => undefined;
    app.session.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    await start();
    finger("Down");
    // Nothing was awaited.
    expect(ear.opened).toBe(1);
    expect(app.session).toHaveBeenCalledTimes(1);
    expect(view().type).toBe("listening");
    await act(async () =>
      arrive({ provider: "fake", max_seconds: 90, token: "t", options: {} }),
    );
    await expect(ear.session).resolves.toMatchObject({ provider: "fake" });
    expect(ear.opened).toBe(1);
  });

  it("only gives me the field when there are no ears", async () => {
    status({ stt: "off" });
    await start();
    finger("Down");
    fireEvent.click(mic(), { detail: 1 });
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
    await press();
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
    await press();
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
    await talkTo("Post the parcel");
    expect(ask.mock.calls[0]![0]).toMatchObject({
      text: "Post the parcel",
      source: "voice",
      earlier: [],
    });
    await pass(1_000);
    expect(store.get(showOnMapAtom)).toEqual([mission(3).id]);
    expect(toast).toHaveBeenCalledWith("On the map.", expect.any(Function));
    expect(view()).toEqual({ type: "speaking", line: "Parcel after 4 PM." });
    expect(said).toEqual(["Parcel after 4 PM."]);
    // The panel says it. The line under the objective does not.
    expect(store.get(directorAtom).line).toBeNull();
    await endSound();
    expect(view()).toEqual({ type: "answer", line: "Parcel after 4 PM." });
  });

  it("each press is one request", async () => {
    answers(done("One."));
    await start();
    await talkTo("Post the parcel");
    answers(done("Two."));
    await talkTo("Water the garden");
    expect(texts()).toEqual(["Post the parcel", "Water the garden"]);
    expect(app.session).toHaveBeenCalledTimes(2);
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

  it("shows the list, and closes", async () => {
    answers({ type: "list", kind: "chore" });
    await start();
    await talkTo("Show me my chores");
    expect(app.navigate).toHaveBeenCalledWith({ to: "/missions" });
    expect(view().type).toBe("closed");
  });

  it("closes when there is nothing to say", async () => {
    answers(done());
    await start();
    await talkTo("Thanks");
    expect(view().type).toBe("closed");
    expect(app.letSleep).toHaveBeenCalledTimes(1);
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
  /** I have let go, and the final text is still on its way. */
  async function letGoEarly(words: string) {
    ear.late = true;
    await start();
    await press();
    await pass(HOLD);
    await hear(words);
    await letGo();
  }
  const arrive = async (final: string) => {
    ear.final = final;
    await act(async () => ear.arrive!());
    await flush();
  };

  it("asks when I let go, and uses that answer when the final text has the same words", async () => {
    answers(done("Parcel after 4 PM."), 1_000);
    await letGoEarly("Post the parcel");
    expect(texts()).toEqual(["Post the parcel"]);
    expect(view()).toEqual({ type: "thinking", words: "Post the parcel" });
    await pass(600);
    await arrive("Post the parcel.");
    await pass(400);
    expect(texts()).toHaveLength(1);
    expect(view()).toMatchObject({ line: "Parcel after 4 PM." });
  });

  it("changes nothing before the final text is there", async () => {
    answers(done("Parcel after 4 PM.", { results: [], undo: vi.fn() }));
    await letGoEarly("Post the parcel");
    await pass(3_000);
    expect(texts()).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
    await arrive("Post the parcel");
    expect(run).toHaveBeenCalledExactlyOnceWith("Parcel after 4 PM.");
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("drops that answer when the final text has other words", async () => {
    answers(done("Wrong."));
    await letGoEarly("Delete the");
    answers(done("Right."));
    await arrive("Delete the note");
    expect(texts()).toEqual(["Delete the", "Delete the note"]);
    expect(said).toEqual(["Right."]);
    expect(run).toHaveBeenCalledExactlyOnceWith("Right.");
  });

  it("a guess that turns out to be noise does nothing at all", async () => {
    answers(done("Wrong.", { results: [], undo: vi.fn() }));
    await letGoEarly("Yeah");
    await arrive("");
    await pass(100);
    expect(run).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(view()).toEqual({ type: "silent", early: false });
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

describe("I press again", () => {
  /** The commands of the first request run, until the test ends them. */
  function saving(outcome: Outcome) {
    let saved: () => void = () => undefined;
    ask.mockImplementationOnce(async ({ mayRun }) => {
      await mayRun!("One.");
      await new Promise<void>((resolve) => (saved = resolve));
      return outcome;
    });
    return () => act(async () => saved());
  }

  it("while Blip thinks: both parts are one request", async () => {
    answers(done("Half."), 2_000);
    await start();
    await talkTo("Post the parcel");
    await press();
    await pass(HOLD);
    await hear("after four");
    expect(view()).toMatchObject({ words: "Post the parcel after four" });
    answers(done("Parcel after 4 PM."));
    await letGo();
    expect(texts()).toEqual(["Post the parcel", "Post the parcel after four"]);
    await pass(3_000);
    expect(said).toEqual(["Parcel after 4 PM."]);
  });

  it("while Blip thinks, and throw that away: the first part goes on", async () => {
    answers(done("Never heard."), 2_000);
    await start();
    await talkTo("Post the parcel");
    await press();
    await pass(HOLD);
    await hear("no wait");
    finger("Move", -100);
    answers(done("Parcel."));
    await letGo();
    expect(texts()).toEqual(["Post the parcel", "Post the parcel"]);
    expect(said).toEqual(["Parcel."]);
  });

  it("while the changes are saved: it is the next request", async () => {
    const saved = saving(done("One.", { results: [], undo: vi.fn() }));
    answers(done("Two."));
    await start();
    await talkTo("Post the parcel");
    await talkTo("Water the garden");
    expect(texts()).toHaveLength(1);
    await saved();
    await pass(100);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual(["Post the parcel", "Water the garden"]);
    expect(said).toEqual(["Two."]);
  });

  it("Blip never talks while I do, and its answer is there when I throw mine away", async () => {
    const saved = saving(done("One.", { results: [], undo: vi.fn() }));
    await start();
    await talkTo("Post the parcel");
    await press();
    await pass(HOLD);
    await hear("And");
    await saved();
    expect(view()).toMatchObject({ type: "listening", words: "And" });
    expect(said).toEqual([]);
    expect(toast).toHaveBeenCalledTimes(1);
    finger("Move", -100);
    await letGo();
    expect(view()).toEqual({ type: "answer", line: "One." });
  });

  it("while a request fails: I can finish, and nothing hangs", async () => {
    const saved = saving(failed("commands"));
    await start();
    await talkTo("Post the parcel");
    await press();
    await pass(HOLD);
    await saved();
    expect(view()).toMatchObject({ type: "listening" });
    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(/go through/),
      null,
      "failed",
    );
    finger("Move", -100);
    await letGo();
    expect(view().type).toBe("closed");
  });

  it("while Blip talks: it stops at once, and hears me", async () => {
    answers(done("A long story."));
    await start();
    await talkTo("Tell me");
    expect(view().type).toBe("speaking");
    await press();
    expect(view()).toMatchObject({ type: "listening", words: "" });
    await pass(HOLD);
    await hear("When is the ferry");
    answers(done("At 6:40."));
    await letGo();
    expect(texts()).toEqual(["Tell me", "When is the ferry"]);
  });

  it("a tap on the panel only stops the voice, and the line stays", async () => {
    answers(done("A long story."));
    await start();
    await talkTo("Tell me");
    fireEvent.click(button("Blip is talking. Tap to stop."));
    await flush();
    expect(view()).toEqual({ type: "answer", line: "A long story." });
    expect(ear.opened).toBe(1);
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
    // It waits as long as I need, with the microphone off.
    await pass(300_000);
    expect(view().type).toBe("question");
    expect(ear.open).toBe(false);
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

  it("is still there when I throw my words away, or say nothing", async () => {
    answers(question("Garden", "Gallery"));
    await start();
    await talkTo("Return the ladder");
    const asked = view();
    await press();
    await pass(HOLD);
    finger("Move", -100);
    await letGo();
    expect(view()).toEqual(asked);
    await press();
    await pass(HOLD);
    await letGo();
    expect(view()).toEqual(asked);
    expect(texts()).toHaveLength(1);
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
    const say = async (words: string) => {
      await act(async () => fireEvent.click(mic()));
      await act(async () => ear.hear(words));
      await act(async () => {
        fireEvent.click(send());
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    };
    await say("See the show");
    await say("The gallery please");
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

describe("places that were found", () => {
  const spot = (name: string, n: number): Found => ({
    ...{ name, address: "", latitude: 1, longitude: n, category: "food" },
    ...{ osm_id: `tile/${n}`, place_id: null, kind: "restaurant" },
    ...{ about: "Restaurant", unnamed: false, closes: null, beside: [] },
  });
  const spots = [spot("Harbour kitchen", 1), spot("Pier cafe", 2)];
  const LINE = "2 food places on the map. The closest is Harbour kitchen.";
  const also = [
    ["first", "one", "number one", "1", "number 1"],
    ["second", "two", "number two", "2", "number 2"],
  ];
  const found: Outcome = {
    type: "places",
    line: LINE,
    answers: spots.map((place, i) => ({
      label: `${i + 1}. ${place.name}, ${i + 1}00 m`,
      also: also[i],
      tap: { type: "open_found", place },
    })),
  };
  async function look() {
    answers(found);
    await start();
    await talkTo("Find food nearby");
    // The director puts them on the map itself.
    act(() => store.set(foundAtom, spots));
  }

  it("are said and shown, and stay until I pick one", async () => {
    await look();
    expect(view()).toMatchObject({ type: "question", line: LINE });
    await endSound();
    await endSound();
    expect(said.join(" ")).toBe(LINE);
    await pass(60_000);
    fireEvent.click(button("2. Pier cafe, 200 m"));
    await flush();
    expect(view().type).toBe("closed");
    expect(store.get(openFoundAtom)).toBe("tile/2");
    expect(store.get(foundAtom)).toHaveLength(2);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each(["The second one.", "Number two", "2", "Number 2.", "The cafe"])(
    "%s opens the second",
    async (words) => {
      await look();
      await talkTo(words);
      expect(store.get(openFoundAtom)).toBe("tile/2");
      expect(ask).toHaveBeenCalledTimes(1);
    },
  );

  it("anything else is a new request, and not an answer", async () => {
    await look();
    answers(done("Milk, on the map."));
    await talkTo("Buy some milk");
    expect(ask.mock.calls[1]![0]).toMatchObject({
      text: "Buy some milk",
      earlier: [],
    });
    expect(store.get(foundAtom)).toEqual([]);
  });

  it("go with the panel when none was picked", async () => {
    await look();
    fireEvent.click(button("Close"));
    expect(store.get(foundAtom)).toEqual([]);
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

  it("a no leaves everything, and the panel closes", async () => {
    answers(done("Gone."), 0, remove);
    await start();
    await talkTo("Delete the first one");
    fireEvent.click(button("No"));
    await flush();
    expect(view().type).toBe("closed");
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

  it("said before Blip had asked is none", async () => {
    let think: () => void = () => undefined;
    let answer: boolean | undefined;
    ask.mockImplementationOnce(async ({ mayRun, confirm }) => {
      await mayRun!("Gone.");
      await new Promise<void>((resolve) => (think = resolve));
      answer = await confirm!({ commands: remove, source: "voice" });
      return { type: "declined" };
    });
    await start();
    await talkTo("Delete the first one");
    await press();
    await pass(HOLD);
    await act(async () => think());
    // The question is under the panel, and I have not seen it.
    await hear("Yes");
    await letGo();
    expect(answer).toBe(false);
    await pass(100);
    expect(texts()).toEqual(["Delete the first one", "Yes"]);
  });

  it("is for the question that I had seen, and not for the next one", async () => {
    const given: boolean[] = [];
    ask.mockImplementationOnce(async ({ mayRun, confirm }) => {
      await mayRun!("Gone.");
      for (const commands of [[move(1), move(2)], remove])
        given.push(await confirm!({ commands, source: "voice" }));
      return { type: "declined" };
    });
    await start();
    await talkTo("Move everything and delete the first one");
    await press();
    await pass(HOLD);
    // I tap the card while I talk, and the next question comes.
    await act(async () => store.get(planAtom)!.answer(true));
    await flush();
    await hear("Yes");
    await letGo();
    expect(given).toEqual([true, false]);
  });

  it("a yes that is only a guess of the service is none", async () => {
    answers(done("Gone."), 0, remove);
    await start();
    await talkTo("Delete the first one");
    ear.late = true;
    await press();
    await pass(HOLD);
    await hear("Yes");
    await letGo();
    expect(run).toHaveBeenCalledTimes(1);
    expect(said).not.toContain("Gone.");
    ear.final = "";
    await act(async () => ear.arrive!());
    await flush();
    // Still open.
    expect(view()).toMatchObject({ line: 'Delete "Mission 1"?' });
  });

  it("to a plan is given on its card, and the panel does not ask as well", async () => {
    answers(done("Both moved."), 0, [move(1), move(2)]);
    await start();
    await talkTo("Move everything");
    expect(store.get(planAtom)).not.toBeNull();
    expect(view()).toEqual({
      type: "question",
      line: "Say yes or no, or tap.",
      answers: [],
    });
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
    const say = async (words: string) => {
      // As a keyboard does it: once to begin, and once to send.
      await act(async () => fireEvent.click(mic()));
      await act(async () => ear.hear(words));
      await act(async () => fireEvent.click(send()));
    };
    await say("Delete the parcel");
    await vi.waitFor(() => expect(view().type).toBe("question"));
    await say(reply);
    await vi.waitFor(() =>
      expect(["closed", "speaking", "answer", "question"]).toContain(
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
  it("an answer goes by itself, 8 seconds after its last word", async () => {
    answers(done("Parcel after 4 PM."));
    await start();
    await talkTo("Post the parcel");
    await pass(20_000);
    expect(view().type).toBe("speaking");
    await endSound();
    expect(app.letSleep).toHaveBeenCalledTimes(1);
    await pass(7_900);
    expect(view().type).toBe("answer");
    await pass(200);
    expect(view().type).toBe("closed");
  });

  it("but not while I talk", async () => {
    answers(done("Parcel after 4 PM."));
    await start();
    await talkTo("Post the parcel");
    await endSound();
    await pass(7_000);
    await press();
    await pass(20_000);
    expect(view().type).toBe("listening");
  });

  it("the page is hidden: the microphone closes, and my words are in the bar", async () => {
    await start();
    await press();
    await hear("Post the parcel");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    hidden.mockRestore();
    expect(ear.open).toBe(false);
    expect(view().type).toBe("closed");
    expect(screen.getByRole("textbox")).toHaveValue("Post the parcel");
    // The finger that is still there has nothing to send.
    await letGo();
    expect(ask).not.toHaveBeenCalled();
  });

  it.each(["Escape", "leaving the map"])("%s", async (how) => {
    const { unmount } = await start();
    await press();
    if (how === "Escape") fireEvent.keyDown(document.body, { key: how });
    else unmount();
    expect(ear.open).toBe(false);
    expect(view().type).toBe("closed");
  });

  it("before the session is there: it is not waited for", async () => {
    app.session.mockReturnValue(new Promise(() => undefined));
    await start();
    await tapMic();
    fireEvent.click(button("Throw away"));
    const [{ signal }] = app.session.mock.calls[0] as [{ signal: AbortSignal }];
    expect(signal.aborted).toBe(true);
    expect(ear.open).toBe(false);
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
    await press();
    expect(view()).toEqual({ type: "error", code });
    // The finger that is still there has nothing to send.
    await pass(HOLD);
    await letGo();
    expect(view()).toEqual({ type: "error", code });
  });

  it.each([
    [new HTTPError(503, []), { type: "error", code: "provider" }],
    [new NetworkError(new Error()), { type: "offline" }],
  ])("of the session: %s", async (error, state) => {
    app.session.mockRejectedValue(error);
    await start();
    await press();
    expect(view()).toEqual(state);
    expect(ear.open).toBe(false);
  });

  it("of the connection, in the middle of a sentence", async () => {
    await start();
    await press();
    await hear("Post the parcel");
    await act(async () => ear.handlers!.onError(new VoiceError("network")));
    expect(view()).toEqual({ type: "offline" });
    expect(bar()).toHaveValue("Post the parcel");
  });

  it("of the director: the words are in the bar, and 'Try again' sends them", async () => {
    answers(failed("unavailable"));
    await start();
    await talkTo("Post the parcel");
    expect(view()).toEqual({ type: "error", code: "provider" });
    expect(bar()).toHaveValue("Post the parcel");

    answers(done("Parcel after 4 PM."));
    fireEvent.click(button("Try again"));
    await flush();
    expect(texts()).toEqual(["Post the parcel", "Post the parcel"]);
    expect(view()).toMatchObject({ line: "Parcel after 4 PM." });
    expect(bar()).toHaveValue("");
    // They were heard already, so the microphone stays off.
    expect(ear.opened).toBe(1);
  });

  it("of the voice, before a word: 'Try again' is a tap on the microphone", async () => {
    app.session.mockRejectedValueOnce(new HTTPError(503, []));
    await start();
    await press();
    fireEvent.click(button("Try again"));
    await flush();
    expect(view()).toMatchObject({ type: "listening", grip: "free" });
    expect(ear.open).toBe(true);
  });

  it("closed after a failure: the next press does not send the old words", async () => {
    answers(failed("unavailable"));
    await start();
    await talkTo("Post the parcel");
    fireEvent.click(button("Type instead"));
    expect(bar()).toHaveValue("Post the parcel");
    await press();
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

  it("half done: the notice offers to take that back", async () => {
    const undo = vi.fn();
    answers({ type: "failed", reason: "commands", error: null, undo });
    await start();
    await talkTo("Post the parcel and pick up another");
    expect(toast).toHaveBeenCalledWith(expect.any(String), undo, "failed");
  });
});

it("the routes have the addresses that these tests answer", () => {
  expect(voiceApi.session.path).toBe("/api/v1/voice/session/");
  expect(voiceApi.speak.path).toBe("/api/v1/voice/speak/");
});
