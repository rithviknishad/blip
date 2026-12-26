/**
 * One conversation with Blip: from the tap on the microphone, over every
 * request and answer, to the end. The microphone stays open all the time, so I
 * can talk while Blip thinks or speaks. Packet 2G.
 *
 * Nothing here waits for what it does not need:
 * - The microphone, the session and the sound open in the same tap.
 * - The director is asked as soon as the words stop changing. Its answer is
 *   used only if the finished sentence has the same words.
 * - The voice is asked for while the changes are being saved.
 * - What changed is on the map before Blip says so.
 */
import { askDirector, type Outcome } from "@/ai/director";
import { confirmPlan, planAtom } from "@/ai/replan/confirmPlan";
import { countChanged } from "@/ai/replan/effects";
import type { EarlierTurn } from "@/ai/types";
import { confirmAtom } from "@/atoms/confirm";
import { barTextAtom } from "@/atoms/hud";
import { dispatch, type Confirm, type ConfirmRequest } from "@/commands";
import {
  apply,
  directorAtom,
  failureText,
  resetDirector,
} from "@/components/Director/useDirector";
import { isLatin } from "@/components/Voice/heard";
import {
  voiceReducer,
  type VoiceAnswer,
  type VoiceEvent,
} from "@/components/Voice/state";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import type { AiStatus } from "@/types/ai/ai";
import type { PlaceRead } from "@/types/place/place";
import voiceApi from "@/types/voice/voiceApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { queryClient } from "@/Utils/request/queryClient";
import { subscribeSession } from "@/Utils/request/session";
import { HTTPError } from "@/Utils/request/types";
import { createSpeechGate, keepAwake } from "@/voice/audio";
import { listen } from "@/voice/conversation/ears";
import {
  prepareSpeech,
  unlockMouth,
  type Speech,
} from "@/voice/conversation/mouth";
import { voiceAtom } from "@/voice/conversation/voiceAtom";
import { plain, yesOrNo } from "@/voice/conversation/yesNo";
import type { VoiceErrorCode } from "@/voice/types";
import type { World } from "@/world/types";
import i18n from "i18next";
import { getDefaultStore } from "jotai";

/** Without a word: at the start, and after an answer. */
const FIRST_WORD_MS = 6_000;
const NEXT_WORD_MS = 8_000;
/** Words that nobody finished. The service is silent about noise. */
const UNFINISHED_MS = 1_500;
/** The words have not changed for this long: maybe that was all. */
const STILL_MS = 200;
/** Each early request costs as much as a real one. */
const MOST_EARLY = 2;
const THINKING_MS = 15_000;
/** The last words of Blip may come back through the microphone this late. */
const ECHO_MS = 1_500;
const MOST_EARLIER = 3;
/** How loud talking is at least, and how far above the noise around me. */
const LOUD = 0.12;
const ABOVE_NOISE = 2;
const LOUD_ENOUGH = 0.6;
const LONGEST_REQUEST = 2_000;

/** What a conversation needs of the screen. `useConversation` keeps it fresh. */
export interface Screen {
  world: World;
  navigate: Parameters<typeof apply>[2];
  /** Closes the card of a mission where it would cover the map. */
  makeRoom: () => void;
}

interface Request {
  words: string;
  world: World;
  navigate: Screen["navigate"];
  outcome: Promise<Outcome>;
  /** Its commands run. From here on it cannot be taken back. */
  answered: boolean;
  timedOut: boolean;
  /** Blip's line, on its way since the answer came. */
  speech: Speech | null;
  /** These were the whole words: go on. */
  commit: () => void;
  drop: () => void;
}

interface Asking {
  answer: (yes: boolean) => void;
}

const store = getDefaultStore();
let screen: Screen | null = null;
let current: Talk | null = null;
/** Counts sign-ins and sign-outs. What an older one brings is dropped. */
let session = 0;

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
const split = (words: string) => words.split(/\s+/).filter(Boolean);

/** Whether `part` is in `whole`, word by word. */
const holds = (whole: string, part: string) =>
  ` ${plain(whole)} `.includes(` ${plain(part)} `);

/** Words of an answer that say nothing about which one it is. */
const SMALL = new Set(
  "the a an at in on to it it's is that one please".split(" "),
);

/** The one answer that these words mean, or null. "The gallery" is enough. */
function answerFor(words: string, answers: readonly VoiceAnswer[]) {
  const said = split(plain(words)).filter((word) => !SMALL.has(word));
  if (said.length === 0) return null;
  const fits = answers.filter(({ label }) => {
    const words = split(plain(label));
    return said.every((word) => words.includes(word));
  });
  return fits.length === 1 ? fits[0] : null;
}

/** What a yes would delete, when that is all it does. */
function deleteQuestion({ commands }: ConfirmRequest, world: World) {
  if (commands.length !== 1) return null;
  const [{ name, args }] = commands;
  const thisOne = i18n.t("common:this_one");
  if (name === "delete_mission") {
    const mission = world.missions.find(({ id }) => id === args.mission_id);
    const title = mission?.title ?? thisOne;
    return i18n.t("director:confirm_delete", { title });
  }
  if (name !== "delete_place") return null;
  const place = world.places.find(({ id }) => id === args.place_id);
  const count = world.missions.filter((m) => m.place === args.place_id).length;
  const ask = i18n.t("place:delete_ask", { name: place?.name ?? thisOne });
  return count ? `${ask} ${i18n.t("place:delete_body_used", { count })}` : ask;
}

/**
 * The panel says the reply, so the notice says something else: what `apply`
 * knows about a single change, and no more than "Done" about several.
 */
function noticeFor({ batch }: Extract<Outcome, { type: "done" }>) {
  const isMany = (batch?.results.length ?? 0) > 1;
  return isMany ? i18n.t("mission:status_done") : "";
}

class Talk {
  private readonly stopped = new AbortController();
  private gate = createSpeechGate();
  /** How loud it is around me while nobody talks. */
  private noise = 0;
  private closeEars: () => void = () => undefined;
  private letSleep: (() => void) | null = null;
  private ended = false;
  /** The microphone is closed, and what Blip is doing may still end. */
  private deaf = false;

  /** Every finished sentence. The service repeats them in front of new words. */
  private finished = "";
  /** How many words of the sentence of now were sent before it was finished. */
  private sent = 0;
  /** The words of the sentence of now. */
  private now = "";
  /** Finished words that wait: for the rest of the sentence, or for a request. */
  private held = "";
  private heardMe = false;

  private request: Request | null = null;
  private early: Request | null = null;
  private earlyTries = 0;
  /** What was asked and answered before, while a question is open. */
  private earlier: EarlierTurn[] = [];
  private answers: VoiceAnswer[] = [];
  private hasAsked = false;
  /** Waits for a yes. */
  private asking: Asking | null = null;

  private speech: Speech | null = null;
  /** Blip's last line, and until when it may be heard again. */
  private lastLine = "";
  private echoUntil = 0;
  /** Someone is really talking: it is not the echo. */
  private loud = false;

  private silence: ReturnType<typeof setTimeout> | undefined;
  private still: ReturnType<typeof setTimeout> | undefined;
  private limit: ReturnType<typeof setTimeout> | undefined;
  /** What was heard and led to nothing. "Try again" sends it once more. */
  lost = "";

  /** Straight from a tap: nothing may be awaited before the microphone. */
  start(again = "") {
    unlockMouth();
    this.send({ type: "open" });
    // I may answer aloud what Blip asked in writing.
    const typed = store.get(directorAtom);
    if (typed.phase === "question") {
      this.earlier = typed.earlier;
      this.answers = typed.answers;
      this.hasAsked = true;
    }

    const coming = query(voiceApi.session)({ signal: this.stopped.signal });
    coming.then(
      ({ max_seconds }) => {
        if (!this.ended)
          this.limit = setTimeout(() => this.timeIsUp(), max_seconds * 1_000);
      },
      (error) => this.lose(error instanceof HTTPError ? "provider" : "network"),
    );
    const ears = listen(coming, {
      onPartial: (text) => this.hear(this.sinceFinished(text), false),
      onFinal: (text) => {
        this.finished = join(this.finished, text);
        this.hear(text, true);
      },
      onLevel: (level) => this.feel(level),
      onError: ({ code }) => this.lose(code),
    });
    this.closeEars = ears.close;
    ears.opened.then(
      () => this.waitForWords(),
      (error: { code?: VoiceErrorCode }) => this.lose(error.code ?? "provider"),
    );
    void keepAwake().then((letSleep) => {
      if (this.ended) letSleep();
      else this.letSleep = letSleep;
    });
    if (again) this.take(again);
  }

  /* What I say ---------------------------------------------------------- */

  private sinceFinished(text: string) {
    return text.startsWith(this.finished)
      ? text.slice(this.finished.length)
      : text;
  }

  private hear(text: string, isFinished: boolean) {
    if (this.ended) return;
    const words = split(text).slice(this.sent).join(" ");
    if (isFinished) this.sent = 0;
    if (!words || this.isEcho(words)) return;
    this.heardMe = true;
    this.hush();
    // I went on, so the request was not all of it. Nothing has changed yet.
    if (this.request && !this.request.answered) {
      this.held = join(this.request.words, this.held);
      this.request.drop();
      this.request = null;
    }
    if (isFinished) {
      this.now = "";
      return this.take(this.withHeld(words));
    }
    this.now = words;
    const all = join(this.held, words);
    this.send({ type: "partial", words: all });
    this.waitForWords();
    this.thinkEarly(all);
  }

  private withHeld(words: string) {
    const all = join(this.held, words);
    this.held = "";
    return all;
  }

  /** The words so far are the whole sentence. */
  sendNow() {
    if (this.ended || !this.now) return;
    this.sent += split(this.now).length;
    const words = this.withHeld(this.now);
    this.now = "";
    this.take(words);
  }

  /** Blip's own voice, back through the microphone. */
  private isEcho(words: string) {
    const maybe = this.speech !== null || performance.now() < this.echoUntil;
    return maybe && !this.loud && holds(this.lastLine, words);
  }

  private feel(level: number) {
    if (this.ended) return;
    this.send({ type: "level", level });
    // Blip thinks and I wait: a car or the street is all there is to hear.
    if (this.request && !this.now && !this.speech)
      this.noise += (Math.min(level, 0.5) - this.noise) / 8;
    if (this.loud || (!this.speech && performance.now() >= this.echoUntil))
      return;
    if (!this.gate.push(level)) return;
    this.loud = true;
    if (this.speech) this.interrupt();
  }

  /** Starts the clock for when nothing more is said. */
  private waitForWords() {
    clearTimeout(this.silence);
    if (this.ended) return;
    const after = (ms: number, then: () => void) => {
      this.silence = setTimeout(then, ms);
    };
    if (this.now) after(UNFINISHED_MS, () => this.sendNow());
    else if (this.request || this.speech) return;
    else if (!this.heardMe)
      after(FIRST_WORD_MS, () => {
        this.stop();
        this.send({ type: "final", words: "" });
      });
    // A question waits as long as I need to think.
    else if (!this.hasAsked) after(NEXT_WORD_MS, () => this.close());
  }

  /* Finished words ------------------------------------------------------ */

  /** A whole sentence: a yes or a no, an answer, or a request. */
  private take(words: string) {
    clearTimeout(this.still);
    clearTimeout(this.silence);
    this.heardMe = true;
    this.show(words);
    if (this.asking) {
      const yes = yesOrNo(words);
      // Other words are a no, and then a request of their own.
      if (yes === null) this.held = words;
      return this.asking.answer(yes === true);
    }
    if (this.request) {
      this.held = words; // Its commands run. Next in line.
      return;
    }
    const answer = answerFor(words, this.answers);
    if (answer) return this.use(answer);
    this.ask(words);
  }

  /** A tap on an answer. */
  choose(answer: VoiceAnswer) {
    if (this.ended) return;
    this.hush();
    if (this.asking) return this.asking.answer(answer.tone === "danger");
    this.show(answer.label);
    this.use(answer);
  }

  private use({ tap }: VoiceAnswer) {
    if (tap.type === "say") return this.ask(tap.text);
    if (tap.type === "save_place") return void this.savePlace(tap.result);
    // The words come back into the bar, and the place form opens.
    this.keepWords(this.earlier[0]?.text ?? "");
    this.close();
    void screen?.navigate({ to: "/places/new" });
  }

  /** A place that the search found: saved first, then its name is the answer. */
  private async savePlace(
    place: Extract<VoiceAnswer["tap"], { type: "save_place" }>["result"],
  ) {
    const mine = session;
    const { name, category, osm_id: search_result_id } = place;
    const busy = { answered: true, words: name } as Request;
    this.request = busy;
    const saved = await dispatch(
      "save_place",
      { name, category, search_result_id },
      { source: "voice" },
    );
    if (session !== mine) return;
    if (saved.ok)
      toastWithUndo(
        i18n.t("place:saved", { name: saved.data.name }),
        saved.undo,
      );
    if (this.ended) return;
    this.request = null;
    if (saved.ok) this.ask(saved.data.name, saved.data);
    else this.sayInstead(commandErrorText(saved.error));
  }

  /* Asking the director ------------------------------------------------- */

  /** Asks before the sentence is finished. Nothing changes until it is. */
  private thinkEarly(words: string) {
    clearTimeout(this.still);
    if (this.early && plain(this.early.words) !== plain(words)) {
      this.early.drop();
      this.early = null;
    }
    // A yes or an answer needs no director.
    if (this.asking || this.request || this.early) return;
    if (this.earlyTries >= MOST_EARLY || answerFor(words, this.answers)) return;
    this.still = setTimeout(() => {
      this.earlyTries += 1;
      this.early = this.think(words);
    }, STILL_MS);
  }

  private ask(words: string, newPlace?: PlaceRead) {
    // Voice takes over from what was typed, and from the card of the last answer.
    if (store.get(directorAtom).phase !== "idle") resetDirector();
    screen?.makeRoom();
    const { early } = this;
    this.early = null;
    this.earlyTries = 0;
    const isSame = early && plain(early.words) === plain(words);
    if (!isSame) early?.drop();
    this.request = isSame ? early : this.think(words, newPlace);
    this.answers = [];
    this.hasAsked = false;
    this.request.commit();
    void this.follow(this.request);
  }

  private think(words: string, newPlace?: PlaceRead): Request {
    const { world, navigate } = screen!;
    const controller = new AbortController();
    let settle!: (whole: boolean) => void;
    const whole = new Promise<boolean>((resolve) => (settle = resolve));
    const request: Request = {
      words,
      // The place was saved a moment ago, and the screen may not know it yet.
      world: newPlace
        ? { ...world, places: [...world.places, newPlace] }
        : world,
      navigate,
      outcome: Promise.resolve({ type: "cancelled" }),
      answered: false,
      timedOut: false,
      speech: null,
      commit: () => settle(true),
      drop: () => {
        settle(false);
        controller.abort();
        request.speech?.drop();
      },
    };
    const timer = setTimeout(() => {
      if (request.answered) return;
      request.timedOut = true;
      request.drop();
    }, THINKING_MS);
    request.outcome = askDirector({
      text: words.slice(0, LONGEST_REQUEST),
      earlier: this.earlier,
      source: "voice",
      world: request.world,
      signal: controller.signal,
      confirm: (asked) => this.confirm(asked, request),
      mayRun: async (line) => {
        request.speech = prepareSpeech(line);
        request.answered = await whole;
        return request.answered;
      },
    }).finally(() => clearTimeout(timer));
    return request;
  }

  private async follow(request: Request) {
    const mine = session;
    let outcome = await request.outcome;
    if (session !== mine) return;
    if (outcome.type === "cancelled") {
      if (!request.timedOut) return; // I went on, or closed the panel.
      outcome = {
        type: "failed",
        reason: "unavailable",
        error: null,
        undo: null,
      };
    }
    if (this.ended) {
      // It was too late to stop it, so say what changed, with a way back.
      const changed =
        (outcome.type === "done" && outcome.batch) ||
        (outcome.type === "failed" && outcome.undo);
      if (changed)
        apply(outcome, request.world, request.navigate, request.words);
      return;
    }
    this.request = null;
    this.settle(outcome, request);
  }

  /** What the director made of it: first on the map, then in words. */
  private settle(outcome: Outcome, request: Request) {
    const { words, world, navigate, speech } = request;
    const goesOn = this.now !== "" || this.held !== "";
    if (goesOn) speech?.drop();
    let text: string;
    switch (outcome.type) {
      case "done":
        this.earlier = [];
        apply(
          { ...outcome, reply: noticeFor(outcome) },
          world,
          navigate,
          words,
        );
        resetDirector(); // Nor does the line under the objective.
        this.forgetWords();
        if (!goesOn) this.answer(outcome, speech);
        break;
      case "question":
        // The question is about half of what I said.
        if (goesOn) this.held = join(words, this.held);
        else {
          const { question, answers } = outcome;
          this.earlier = [...this.earlier, { text: words, question }].slice(
            -MOST_EARLIER,
          );
          this.answers = answers;
          this.hasAsked = true;
          this.answer(outcome, speech);
        }
        break;
      case "list":
        apply(outcome, world, navigate, words);
        this.leave();
        return;
      case "failed":
        if (outcome.reason === "offline" || outcome.reason === "unavailable") {
          this.lost = join(words, this.held, this.now);
          this.fail(outcome.reason === "offline" ? "network" : "provider");
          return;
        }
        this.earlier = [];
        this.keepWords(words);
        speech?.drop();
        text = failureText(outcome, world.local_now);
        if (goesOn) toastWithUndo(text, outcome.undo);
        else {
          this.sayInstead(text);
          // A part of it was done. The notice offers to take that back.
          if (outcome.undo)
            toastWithUndo(i18n.t("director:failed"), outcome.undo);
        }
        break;
      case "declined":
        this.earlier = [];
        speech?.drop();
        if (!goesOn) this.send({ type: "outcome", outcome });
    }
    if (this.held && !this.now) this.nextInLine();
    else this.waitForWords();
  }

  /** What I said while the last request was running. */
  private nextInLine() {
    // The world on the screen follows a change a moment later.
    setTimeout(() => {
      if (this.ended || this.request || this.now || !this.held) return;
      this.take(this.withHeld(""));
    }, 50);
  }

  /* What Blip says ------------------------------------------------------ */

  /** My words, with Blip thinking about them. */
  private show(words: string) {
    this.send({ type: "partial", words });
    this.send({ type: "final", words });
  }

  private answer(
    outcome: Extract<VoiceEvent, { type: "outcome" }>["outcome"],
    speech: Speech | null,
  ) {
    this.send({ type: "outcome", outcome, aloud: speech !== null });
    void this.say(speech);
  }

  /** A line of the app itself, where the director has none. */
  private sayInstead(reply: string) {
    this.answer(
      { type: "done", reply, mission_id: null, batch: null },
      prepareSpeech(reply),
    );
  }

  private async say(speech: Speech | null) {
    if (!speech) return this.waitForWords();
    this.speech = speech;
    this.lastLine = speech.line;
    this.loud = false;
    const threshold = Math.min(
      LOUD_ENOUGH,
      Math.max(LOUD, this.noise * ABOVE_NOISE),
    );
    this.gate = createSpeechGate({ threshold });
    clearTimeout(this.silence);
    await speech.play();
    if (this.speech !== speech) return; // I talked, or it is over.
    this.speech = null;
    this.echoUntil = performance.now() + ECHO_MS;
    this.send({ type: "spoken" });
    this.waitForWords();
  }

  private hush() {
    const { speech } = this;
    if (!speech) return;
    this.speech = null;
    speech.drop();
    this.send({ type: "interrupted" });
  }

  interrupt() {
    this.hush();
    this.waitForWords();
  }

  /**
   * Blip asks for a yes. A delete is asked in the panel. A plan has its own
   * card, and several changes the app's dialog, which names each of them. Then
   * the panel only listens: nothing is said twice.
   */
  private async confirm(
    asked: ConfirmRequest,
    { words, world }: Request,
  ): ReturnType<Confirm> {
    if (this.ended) return false;
    const say = (label: string, tone?: VoiceAnswer["tone"]) =>
      ({ label, tap: { type: "say", text: label }, tone }) as VoiceAnswer;

    let answered: Promise<boolean>;
    let line = deleteQuestion(asked, world);
    if (line) {
      answered = new Promise((answer) => (this.asking = { answer }));
      const answers = [
        say(i18n.t("director:confirm_yes"), "danger"),
        say(i18n.t("director:confirm_no")),
      ];
      this.send({
        type: "outcome",
        outcome: { type: "question", question: line, answers },
      });
    } else {
      answered = confirmPlan(world)(asked);
      const plan = store.get(planAtom);
      this.asking = plan ?? store.get(confirmAtom);
      const { commands } = asked;
      const mixed = commands.some(
        ({ name }) =>
          !["update_mission", "set_days", "delete_mission"].includes(name),
      );
      line = plan
        ? i18n.t("director:confirm_many", { count: countChanged(plan.effects) })
        : i18n.t(mixed ? "director:confirm_changes" : "director:confirm_many", {
            count: commands.length,
          });
      this.send({ type: "outcome", outcome: { type: "declined" } });
    }
    void this.say(prepareSpeech(line));

    const yes = await answered;
    this.asking = null;
    if (this.ended) return false;
    this.hush();
    if (!this.now && !this.held) this.show(words);
    return yes;
  }

  /* The end ------------------------------------------------------------- */

  /** Words that led to nothing yet. */
  private unsaid() {
    const { request } = this;
    const asked = request && !request.answered ? request.words : "";
    return join(asked, this.held, this.now);
  }

  private keepWords(words: string) {
    if (words && isLatin(words)) store.set(barTextAtom, words);
  }

  /** The words that came into the bar have led to something after all. */
  private forgetWords() {
    if (!this.lost) return;
    this.lost = "";
    store.set(barTextAtom, "");
  }

  /** Whether Blip is busy with my last words, which need no microphone. */
  private get mayEnd() {
    const busy = this.request !== null || this.speech !== null;
    return busy && !this.asking && !this.hasAsked && !this.now;
  }

  /** The ears are gone. */
  private lose(code: VoiceErrorCode) {
    if (this.ended || this.deaf) return;
    if (this.mayEnd) return this.goDeaf();
    this.lost = this.unsaid();
    this.fail(code);
  }

  private timeIsUp() {
    if (this.ended || this.deaf) return;
    if (this.mayEnd) this.goDeaf();
    else this.leave();
  }

  private goDeaf() {
    this.deaf = true;
    this.closeEars();
  }

  private fail(code: VoiceErrorCode) {
    this.stop();
    this.keepWords(this.lost);
    this.send({ type: "failed", code });
  }

  /** Closes it, and leaves what I said in the bar. */
  leave() {
    const words = this.ended ? "" : this.unsaid();
    this.close();
    this.keepWords(words);
  }

  close() {
    this.stop();
    this.lost = "";
    this.send({ type: "close" });
  }

  /** Everything closes, and a question is answered with no. */
  stop() {
    if (this.ended) return;
    this.ended = true;
    for (const timer of [this.silence, this.still, this.limit])
      clearTimeout(timer);
    this.closeEars();
    this.stopped.abort();
    this.speech?.drop();
    this.speech = null;
    this.early?.drop();
    if (this.request && !this.request.answered) this.request.drop();
    this.asking?.answer(false);
    this.letSleep?.();
  }

  private send(event: VoiceEvent) {
    if (current === this)
      store.set(voiceAtom, (state) => voiceReducer(state, event));
  }
}

/* What the screen uses -------------------------------------------------- */

/** Null when the map is covered. Then the conversation is over. */
export function setScreen(next: Screen | null) {
  if (!next) current?.leave();
  screen = next;
}

/** The microphone was tapped. False when voice is off: then I type. */
export function startTalking(): boolean {
  const status = queryClient.getQueryData<AiStatus>(
    queries.aiStatus().queryKey,
  );
  if (!screen || status?.stt !== "ready") return false;
  const again = current?.lost ?? "";
  current?.stop();
  current = new Talk();
  current.lost = again;
  current.start(again);
  screen.makeRoom(); // After the microphone, which needs the tap.
  return true;
}

export const talk = {
  sendNow: () => current?.sendNow(),
  choose: (answer: VoiceAnswer) => current?.choose(answer),
  interrupt: () => current?.interrupt(),
  /** The page is hidden. What I said goes into the bar. */
  leave: () => current?.leave(),
  close: () => current?.close(),
};

/** A conversation belongs to the session in which it began. */
subscribeSession(() => {
  session += 1;
  current?.close();
  current = null;
});
