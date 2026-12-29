/**
 * One conversation with Blip: over every request and answer, to the end. Packet
 * 2G, and ADR 0030.
 *
 * The microphone is on only while I hold it, or from a tap to the next. I say
 * when I begin and when I have finished, so no noise can do either. Nothing is
 * sent that I did not send, and the words on the way are only shown.
 *
 * Nothing here waits for what it does not need:
 * - The microphone, the session and the sound open in the same press.
 * - The director is asked as soon as I let go. Its answer is used only if the
 *   final text has the same words.
 * - The voice is asked for while the changes are being saved.
 * - What changed is on the map before Blip says so.
 */
import { askDirector, type Outcome } from "@/ai/director";
import { clearFound, openFound, openFoundAtom } from "@/ai/nearby/state";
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
  CLOSED,
  voiceReducer,
  type Grip,
  type VoiceAnswer,
  type VoiceEvent,
  type VoiceState,
} from "@/components/Voice/state";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import { canVibrate, vibrationOnAtom } from "@/sound/settings";
import type { AiStatus } from "@/types/ai/ai";
import type { PlaceRead } from "@/types/place/place";
import voiceApi from "@/types/voice/voiceApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { queryClient } from "@/Utils/request/queryClient";
import { subscribeSession } from "@/Utils/request/session";
import { HTTPError } from "@/Utils/request/types";
import { keepAwake } from "@/voice/audio";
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

/** An answer goes by itself. A question stays. */
const ANSWER_MS = 8_000;
const THINKING_MS = 15_000;
/** The session ends by itself, and the last text needs a moment before that. */
const SPARE_S = 5;
/** "Now", where the phone can shake. */
const BUZZ_MS = 15;
const MOST_EARLIER = 3;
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

/** One time of talking, from the press until Blip has my words. */
interface Recording {
  /** The microphone is on. */
  on: boolean;
  /** I have finished, and the final text is on its way. */
  sent: boolean;
  /** The words so far: to show, and never to act on. */
  words: string;
  /** What Blip had asked for when I began. My words can be a yes to that alone. */
  asked: Asking | null;
  limit: ReturnType<typeof setTimeout> | undefined;
  finish: () => Promise<string>;
  close: () => void;
}

const store = getDefaultStore();
let screen: Screen | null = null;
let current: Talk | null = null;
/** Counts sign-ins and sign-outs. What an older one brings is dropped. */
let session = 0;

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
const split = (words: string) => words.split(/\s+/).filter(Boolean);

/** Words of an answer that say nothing about which one it is. */
const SMALL = new Set(
  "the a an at in on to it it's is that one please".split(" "),
);

/** The one answer that these words mean, or null. "The gallery" is enough. */
function answerFor(words: string, answers: readonly VoiceAnswer[]) {
  const said = split(plain(words)).filter((word) => !SMALL.has(word));
  const whole = plain(words);
  const numbered = answers.find(({ also }) =>
    also?.some((other) => [whole, said.join(" ")].includes(other)),
  );
  if (numbered) return numbered;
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
  if (name === "delete_chapter") {
    const chapter = world.chapters.find(({ id }) => id === args.chapter_id);
    const ask = i18n.t("chapter:delete_ask", {
      title: chapter?.title ?? thisOne,
    });
    const body = args.with_missions ? "delete_body_all" : "delete_body";
    return `${ask} ${i18n.t(`chapter:${body}`)}`;
  }
  if (name !== "delete_place") return null;
  const place = world.places.find(({ id }) => id === args.place_id);
  const count = world.missions.filter((m) => m.place === args.place_id).length;
  const ask = i18n.t("place:delete_ask", { name: place?.name ?? thisOne });
  return count ? `${ask} ${i18n.t("place:delete_body_used", { count })}` : ask;
}

class Talk {
  private ended = false;
  private recording: Recording | null = null;
  /** What Blip does and says while I talk. The panel shows it when I am done. */
  private under: VoiceState = CLOSED;
  /** Words that wait: for the rest of what I say, or for a request. */
  private held = "";

  private request: Request | null = null;
  /** Asked with the words on the screen, before the final text is there. */
  private early: Request | null = null;
  /** What was asked and answered before, while a question is open. */
  private earlier: EarlierTurn[] = [];
  private answers: VoiceAnswer[] = [];
  /** Waits for a yes. */
  private asking: Asking | null = null;
  private speech: Speech | null = null;

  private awake: Promise<() => void> | null = null;
  private leaving: ReturnType<typeof setTimeout> | undefined;
  /** What was heard and led to nothing. "Try again" sends it once more. */
  lost = "";

  constructor() {
    // I may answer aloud what Blip asked in writing.
    const typed = store.get(directorAtom);
    if (typed.phase !== "question") return;
    this.earlier = typed.earlier;
    this.answers = typed.answers;
  }

  get isOver() {
    return this.ended;
  }

  /* What I say ---------------------------------------------------------- */

  /** Straight from the press: nothing may be awaited before the microphone. */
  press(grip: Grip) {
    if (this.ended || this.recording) return;
    clearTimeout(this.leaving);
    this.hush();
    // Nothing has changed yet, so what I say now belongs to the same request.
    if (this.request && !this.request.answered) {
      this.held = join(this.request.words, this.held);
      this.request.drop();
      this.request = null;
    }
    this.awake ??= keepAwake();
    this.under = store.get(voiceAtom);

    const stopped = new AbortController();
    const mine: Recording = {
      on: false,
      sent: false,
      words: "",
      asked: this.asking,
      limit: undefined,
      finish: async () => "",
      close: () => undefined,
    };
    this.recording = mine;
    this.show({ type: "open", grip });

    const coming = query(voiceApi.session)({ signal: stopped.signal });
    coming.then(
      ({ max_seconds }) => {
        if (this.recording === mine && !mine.sent)
          mine.limit = setTimeout(
            () => this.fill(mine),
            (max_seconds - SPARE_S) * 1_000,
          );
      },
      (error) =>
        this.lose(mine, error instanceof HTTPError ? "provider" : "network"),
    );
    const ears = listen(coming, {
      onOpen: () => {
        if (this.recording !== mine) return;
        mine.on = true;
        this.show({ type: "on" });
        if (store.get(vibrationOnAtom) && canVibrate())
          navigator.vibrate(BUZZ_MS);
      },
      onPartial: (words) => {
        if (this.recording !== mine) return;
        mine.words = words;
        this.show({ type: "partial", words: join(this.held, words) });
      },
      onLevel: (level) => {
        if (this.recording === mine) this.show({ type: "level", level });
      },
      onError: ({ code }) => this.lose(mine, code),
    });
    ears.opened.catch((error: { code?: VoiceErrorCode }) =>
      this.lose(mine, error.code ?? "provider"),
    );
    mine.finish = ears.finish;
    mine.close = () => {
      clearTimeout(mine.limit);
      stopped.abort();
      ears.close();
    };
  }

  hold(grip: Grip) {
    if (this.recording && !this.recording.sent)
      this.show({ type: "grip", grip });
  }

  /** I have let go, or tapped "Send": that was all. */
  async send() {
    const mine = this.recording;
    if (!mine || mine.sent) return;
    if (!mine.on) return this.nothing(true);
    mine.sent = true;
    clearTimeout(mine.limit);
    // Here and not in the press: for iOS, only letting go is a tap.
    unlockMouth();
    const soFar = join(this.held, mine.words);
    this.show({ type: "sent", words: soFar });
    const text = mine.finish();
    if (mine.words) this.thinkEarly(soFar);

    const words = (await text).trim();
    if (this.recording !== mine) return; // Closed, or it failed.
    if (!words) return this.nothing(false);
    this.endRecording();
    this.take(this.withHeld(words), mine.asked);
  }

  /** I slid away, or tapped the bin: none of it is sent. */
  cancel() {
    if (this.recording) this.dropRecording(null);
  }

  /** The longest time is over. What I said stays until I send it. */
  private fill(mine: Recording) {
    if (this.recording !== mine || mine.sent) return;
    this.show({ type: "full" });
    void mine.finish().then((words) => {
      if (this.recording !== mine) return;
      mine.words = words;
      this.show({ type: "partial", words: join(this.held, words) });
    });
  }

  private nothing(early: boolean) {
    this.dropRecording({ type: "nothing", early });
  }

  /** Goes back to what was there. When that is nothing, `event` says why. */
  private dropRecording(event: VoiceEvent | null) {
    this.endRecording();
    this.early?.drop();
    this.early = null;
    // The request that I wanted to add to goes on without it.
    if (this.held && !this.request) return this.take(this.withHeld(""));
    const { type } = this.under;
    const isOpen =
      type === "question" || type === "answer" || type === "thinking";
    if (isOpen || !event) store.set(voiceAtom, isOpen ? this.under : CLOSED);
    else this.show(event);
    this.rest();
  }

  private endRecording() {
    this.recording?.close();
    this.recording = null;
  }

  private withHeld(words: string) {
    const all = join(this.held, words);
    this.held = "";
    return all;
  }

  /* Finished words ------------------------------------------------------ */

  /** All that I said: a yes or a no, an answer, or a request. */
  private take(words: string, asked: Asking | null = null) {
    this.tell({ type: "sent", words });
    if (this.asking) {
      // Other words are a no, and then a request of their own. So is a yes to a
      // question that I had not seen.
      const yes = asked === this.asking ? yesOrNo(words) : null;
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
    this.tell({ type: "sent", words: answer.label });
    this.use(answer);
  }

  private use({ tap }: VoiceAnswer) {
    if (tap.type === "say") return this.ask(tap.text);
    if (tap.type === "open_found") {
      openFound(tap.place);
      return this.close();
    }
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

  /** Asks with the words on the screen. Nothing changes until they are final. */
  private thinkEarly(words: string) {
    // A yes or an answer needs no director.
    if (this.asking || this.request || answerFor(words, this.answers)) return;
    this.early = this.think(words);
  }

  private ask(words: string, newPlace?: PlaceRead) {
    // Voice takes over from what was typed, and from the card of the last answer.
    if (store.get(directorAtom).phase !== "idle") resetDirector();
    clearFound();
    screen?.makeRoom();
    const { early } = this;
    this.early = null;
    const isSame = early && plain(early.words) === plain(words);
    if (!isSame) early?.drop();
    this.request = isSame ? early : this.think(words, newPlace);
    this.answers = [];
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
    // I talk again, or have done so. Then Blip doesn't talk over me.
    const goesOn = this.recording !== null || this.held !== "";
    if (goesOn) speech?.drop();
    let text: string;
    switch (outcome.type) {
      case "done":
        this.earlier = [];
        // The panel says the reply.
        apply({ ...outcome, reply: "" }, world, navigate, words);
        resetDirector(); // Nor does the line under the objective.
        this.forgetWords();
        if (!goesOn) this.answer(outcome, speech);
        else if (this.recording) this.tell({ type: "outcome", outcome });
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
          this.answer(outcome, speech);
        }
        break;
      case "places": {
        this.earlier = [];
        this.answers = outcome.answers;
        this.forgetWords();
        const { line: question, answers } = outcome;
        const found = { type: "question", question, answers } as const;
        if (!goesOn) this.answer(found, speech);
        else if (this.recording) this.tell({ type: "outcome", outcome: found });
        break;
      }
      case "list":
        apply(outcome, world, navigate, words);
        this.leave();
        return;
      case "failed":
        if (outcome.reason === "offline" || outcome.reason === "unavailable") {
          // It is asked again, together with what I am saying now.
          if (this.recording) this.held = join(words, this.held);
          else {
            this.lost = join(words, this.held);
            this.fail(outcome.reason === "offline" ? "network" : "provider");
          }
          return;
        }
        this.earlier = [];
        this.keepWords(words);
        speech?.drop();
        text = failureText(outcome, world.local_now);
        if (goesOn) {
          toastWithUndo(text, outcome.undo, "failed");
          if (this.recording) this.tell({ type: "close" });
        } else {
          this.sayInstead(text);
          // A part of it was done. The notice offers to take that back.
          if (outcome.undo)
            toastWithUndo(i18n.t("director:failed"), outcome.undo, "failed");
        }
        break;
      case "declined":
        this.earlier = [];
        speech?.drop();
        // Words that are next in line keep the panel open.
        if (this.recording || !this.held)
          this.tell({ type: "outcome", outcome });
    }
    if (this.recording) return;
    if (this.held) this.nextInLine();
    else this.rest();
  }

  /** What I said while the last request was running. */
  private nextInLine() {
    // The world on the screen follows a change a moment later.
    setTimeout(() => {
      if (this.ended || this.request || this.recording || !this.held) return;
      this.take(this.withHeld(""));
    }, 50);
  }

  /* What Blip says ------------------------------------------------------ */

  private answer(
    outcome: Extract<VoiceEvent, { type: "outcome" }>["outcome"],
    speech: Speech | null,
  ) {
    this.tell({ type: "outcome", outcome, aloud: speech !== null });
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
    if (!speech) return this.rest();
    if (this.recording) return speech.drop();
    this.speech = speech;
    clearTimeout(this.leaving);
    await speech.play();
    if (this.speech !== speech) return; // I stopped it, or it is over.
    this.speech = null;
    this.tell({ type: "spoken" });
    this.rest();
  }

  private hush() {
    const { speech } = this;
    if (!speech) return;
    this.speech = null;
    speech.drop();
    this.tell({ type: "spoken" });
  }

  /** A tap while Blip talks. The line stays, to be read. */
  interrupt() {
    this.hush();
    this.rest();
  }

  /**
   * Blip asks for a yes. A delete is asked in the panel. A plan has its own
   * card, and several changes the app's dialog, which names each of them. Then
   * the panel only says that I can answer aloud: nothing is asked twice.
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
      this.tell({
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
      const question = i18n.t("voice:yes_or_no");
      this.tell({
        type: "outcome",
        outcome: { type: "question", question, answers: [] },
      });
    }
    void this.say(prepareSpeech(line));

    const yes = await answered;
    this.asking = null;
    if (this.ended) return false;
    this.hush();
    if (!this.held) this.tell({ type: "sent", words });
    return yes;
  }

  /* The end ------------------------------------------------------------- */

  /** Words that led to nothing yet. */
  private unsaid() {
    const { request } = this;
    const asked = request && !request.answered ? request.words : "";
    return join(asked, this.held, this.recording?.words ?? "");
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

  /** The ears are gone while I talk. */
  private lose(mine: Recording, code: VoiceErrorCode) {
    if (this.recording !== mine) return;
    this.lost = this.unsaid();
    this.fail(code);
  }

  private fail(code: VoiceErrorCode) {
    this.stop();
    this.keepWords(this.lost);
    this.tell({ type: "failed", code });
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
    this.tell({ type: "close" });
  }

  /** Nobody talks and nothing runs. An answer goes, and a question waits. */
  private rest() {
    clearTimeout(this.leaving);
    if (this.ended || this.recording || this.speech) return;
    if (this.request && !this.asking) return;
    this.letSleep();
    const { type } = store.get(voiceAtom);
    if (type === "closed") this.stop();
    else if (type === "answer" || type === "silent")
      this.leaving = setTimeout(() => this.close(), ANSWER_MS);
  }

  private letSleep() {
    void this.awake?.then((letSleep) => letSleep());
    this.awake = null;
  }

  /** Everything closes, and a question is answered with no. */
  stop() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.leaving);
    this.endRecording();
    this.speech?.drop();
    this.speech = null;
    this.early?.drop();
    if (this.request && !this.request.answered) this.request.drop();
    this.asking?.answer(false);
    this.letSleep();
    // The places go with their answers, unless one of them was picked.
    if (!store.get(openFoundAtom)) clearFound();
  }

  /** What I do is seen at once. */
  private show(event: VoiceEvent) {
    if (current === this)
      store.set(voiceAtom, (state) => voiceReducer(state, event));
  }

  /** What Blip does waits under the panel while I talk. */
  private tell(event: VoiceEvent) {
    if (this.recording) this.under = voiceReducer(this.under, event);
    else this.show(event);
  }

  /** What led to nothing, once more. */
  again(words: string) {
    this.lost = words;
    unlockMouth();
    this.awake = keepAwake();
    this.take(words);
  }
}

/* What the screen uses -------------------------------------------------- */

/** Null when the map is covered. Then the conversation is over. */
export function setScreen(next: Screen | null) {
  if (!next) current?.leave();
  screen = next;
}

/** The microphone was pressed. False when voice is off: then I type. */
export function startTalking(grip: Grip = "free"): boolean {
  const status = queryClient.getQueryData<AiStatus>(
    queries.aiStatus().queryKey,
  );
  if (!screen || status?.stt !== "ready") return false;
  if (!current || current.isOver) current = new Talk();
  current.press(grip);
  screen.makeRoom(); // After the microphone, which needs the press.
  return true;
}

export const talk = {
  hold: (grip: Grip) => current?.hold(grip),
  send: () => void current?.send(),
  /** What I say now is thrown away. The conversation goes on. */
  cancel: () => current?.cancel(),
  choose: (answer: VoiceAnswer) => current?.choose(answer),
  interrupt: () => current?.interrupt(),
  /** "Try again": the words that led to nothing, or else the microphone. */
  retry: () => {
    const words = current?.lost;
    if (!words || !screen) return void startTalking();
    current = new Talk();
    current.again(words);
  },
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
