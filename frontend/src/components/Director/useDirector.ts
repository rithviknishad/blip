/**
 * The director's one shared state: what it is doing, what it last said and
 * which question is open. Every answer runs here, so the bar and the brief
 * always agree. Packet 1K.
 */
import { askDirector, type Answer, type Outcome } from "@/ai/director";
import { clearFound, openFound } from "@/ai/nearby/state";
import { confirmPlan } from "@/ai/replan/confirmPlan";
import type { EarlierTurn } from "@/ai/types";
import {
  barTextAtom,
  completedTitleAtom,
  hiddenKindsAtom,
  showOnMapAtom,
} from "@/atoms/hud";
import { aiOnAtom } from "@/atoms/settings";
import { dispatch, type BatchResult } from "@/commands";
import { startedText } from "@/components/Checklist/notTicked";
import { shownItems } from "@/engine/checklist";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import type { AiStatus } from "@/types/ai/ai";
import type { ChapterMoved, ChapterRead } from "@/types/chapter/chapter";
import type { EventRead } from "@/types/event/event";
import {
  MISSION_KINDS,
  type MissionKind,
  type MissionRead,
} from "@/types/mission/mission";
import {
  getConnection,
  useConnection,
  type Connection,
} from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { subscribeSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import i18n from "i18next";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { useCallback } from "react";

export interface DirectorState {
  phase: "idle" | "thinking" | "question";
  /** The words of the last request. */
  text: string;
  /** The questions asked so far in this exchange, at most 3. */
  earlier: EarlierTurn[];
  /** What Blip last said, or the open question. */
  line: string | null;
  answers: Answer[];
}

type Navigate = ReturnType<typeof useNavigate>;

const TIMEOUT_MS = 15_000;
const MAX_EARLIER = 3;
const CHANGING = ["create_mission", "update_mission", "set_days"] as const;

const store = getDefaultStore();

const EMPTY: DirectorState = {
  phase: "idle",
  text: "",
  earlier: [],
  line: null,
  answers: [],
};

export const directorAtom = atom<DirectorState>(EMPTY);
/** When `line` came, for the 60 seconds it stays on the brief. */
export const lineShownAtAtom = atom<number | null>(null);

/**
 * The one operation that may run at a time: an ask, or a save from an option.
 * `reset` and sign-out clear it, so whatever comes back late is dropped.
 */
let busy: object | null = null;
let inflight: AbortController | null = null;
/** Counts sign-ins and sign-outs. A result from an older count is dropped. */
let session = 0;
/** Places saved from an option, by the option's search ID, so a tap saves once. */
const savedPlaces = new Map<string, string>();

const update = (patch: Partial<DirectorState>) =>
  store.set(directorAtom, (state) => ({ ...state, ...patch }));

const showLine = (line: string | null) => {
  update({ line });
  store.set(lineShownAtAtom, line ? Date.now() : null);
};

/**
 * The one place that decides whether Blip may be asked now: AI on, the API
 * reachable, and the status not "off" or "limit_reached". Every way to ask uses it.
 */
function mayAsk(): boolean {
  if (!store.get(aiOnAtom)) return false;
  if (getConnection() !== "online") return false;
  const status = queryClient.getQueryData<AiStatus>(
    queries.aiStatus().queryKey,
  );
  return status?.text !== "off" && status?.text !== "limit_reached";
}

/**
 * The 1st of next month, as the user's own clock says it. `localNow` is the
 * world's local time, such as "2026-12-28T06:20", so the device clock is not used.
 */
export function firstOfNextMonth(localNow: string) {
  const [year, month] = localNow.slice(0, 7).split("-").map(Number);
  const first = new Date(Date.UTC(year, month, 1));
  const name = first.toLocaleDateString(i18n.language, {
    month: "long",
    timeZone: "UTC",
  });
  return `1 ${name}`;
}

/** Missions changed by a batch, and their kinds. Read from the results only. */
function changedMissions(batch: BatchResult) {
  const missions = batch.results.flatMap((result) => {
    if (!result.ok) return [];
    if (result.name === "move_chapter")
      return (result.data as ChapterMoved).missions;
    return CHANGING.some((name) => name === result.name)
      ? [result.data as MissionRead]
      : [];
  });
  return {
    ids: missions.map(({ id }) => id),
    kinds: new Set<MissionKind>(missions.map(({ kind }) => kind)),
  };
}

/**
 * Days set by one `set_days`: the dates whose entry differs from before. The
 * proposal's own list is not in the result, so this is the count the app saw.
 */
function daysChanged(before: World, mission: MissionRead) {
  const old = before.missions.find(({ id }) => id === mission.id);
  const oldDays = new Map(
    (old?.overrides ?? []).map((day) => [day.date, JSON.stringify(day)]),
  );
  const newDays = new Map(
    mission.overrides.map((day) => [day.date, JSON.stringify(day)]),
  );
  const dates = new Set([...oldDays.keys(), ...newDays.keys()]);
  return [...dates].filter((date) => oldDays.get(date) !== newDays.get(date))
    .length;
}

/** Titles of the missions of `before` that are no longer on the device. */
function removedTitles(before: World): string[] {
  const cached = queryClient.getQueryData<MissionRead[]>(
    queries.missions().queryKey,
  );
  if (!cached) return [];
  const kept = new Set(cached.map(({ id }) => id));
  return before.missions
    .filter(({ id }) => !kept.has(id))
    .map(({ title }) => title);
}

/** The chapter of `before` that is no longer on the device. */
function removedChapter(before: World) {
  const cached = queryClient.getQueryData<ChapterRead[]>(
    queries.chapters().queryKey,
  );
  return cached
    ? before.chapters.find(({ id }) => !cached.some((one) => one.id === id))
    : undefined;
}

/** What a notice says about these, as the buttons of the card do. */
const SAID = {
  complete: "mission:completed_notice",
  skip: "mission:skipped_notice",
  start_navigation: "mission:started_notice",
} as const;

/** The mission that one of these was about, by the event that it left. */
function missionIn(before: World, data: unknown) {
  const { event = data } = data as { event?: EventRead };
  const { mission } = event as EventRead;
  return before.missions.find(({ id }) => id === mission);
}

/** What a notice says when chapters or lists changed, and nothing else did. */
function chapterNotice(batch: BatchResult, before: World): string | null {
  const [first] = batch.results;
  if (!first?.ok) return null;
  // A chapter comes first, and then what is in it.
  if (first.name === "create_chapter") {
    const { title } = first.data as ChapterRead;
    return i18n.t("chapter:saved", { title });
  }
  if (batch.results.length > 1) return null;
  if (first.name === "move_chapter") {
    const { title } = (first.data as ChapterMoved).chapter;
    return i18n.t("chapter:moved", { title });
  }
  if (first.name === "update_chapter") {
    const now = first.data as ChapterRead;
    const old = before.chapters.find(({ id }) => id === now.id);
    const { title } = now;
    if (old && (old.ended_at === null) !== (now.ended_at === null))
      return i18n.t(now.ended_at ? "chapter:ended" : "chapter:reopened", {
        title,
      });
    if (old && old.focused_at !== now.focused_at)
      return i18n.t("chapter:focused", { title });
    return i18n.t("chapter:saved", { title });
  }
  if (first.name === "tick_items") {
    const { id, title, checklist } = first.data as ChapterRead | MissionRead;
    const mission = before.missions.find((one) => one.id === id);
    const left = shownItems(
      { ...mission, checklist },
      mission?.derived ?? null,
      before.local_now.slice(0, 10),
    ).filter(({ ticked }) => !ticked).length;
    const said =
      left > 0
        ? i18n.t("chapter:checklist_left", { count: left })
        : i18n.t("chapter:checklist_all");
    return `${title}: ${said}`;
  }
  return null;
}

/**
 * The notice for a batch. Every write has one, so there is always something to undo.
 * It names what changed. Blip's own line stands under the objective already.
 */
function noticeForBatch(batch: BatchResult, before: World, reply: string) {
  const ok = batch.results.filter((result) => result.ok);
  const only = batch.results.length === 1 && ok.length === 1 ? ok[0] : null;
  if (only?.name === "set_days") {
    const mission = only.data as MissionRead;
    const changed = daysChanged(before, mission);
    // Sent again, nothing changes: say how many days the week has now.
    const days = changed > 0 ? changed : mission.overrides.length;
    if (days > 0)
      return i18n.t("director:days_set", { title: mission.title, count: days });
    return i18n.t("mission:saved", { title: mission.title });
  }
  const about = chapterNotice(batch, before);
  if (about) return about;
  const created = ok.filter(
    (result) => result.name === "create_mission",
  ).length;
  if (created === 1) return i18n.t("director:added_one");
  if (created > 1) return i18n.t("director:added_many", { count: created });
  if (batch.results.length > 1) return i18n.t("mission:status_done");
  if (only && only.name in SAID) {
    const mission = missionIn(before, only.data);
    if (mission && only.name === "start_navigation")
      return startedText(mission, before);
    return i18n.t(SAID[only.name as keyof typeof SAID], {
      title: mission?.title ?? "",
    });
  }
  const gone = removedChapter(before);
  if (gone) return i18n.t("chapter:deleted", { title: gone.title });
  const removed = removedTitles(before);
  if (removed.length === 1)
    return i18n.t("mission:deleted", { title: removed[0] });
  const updated = ok.find((result) => result.name === "update_mission");
  if (updated)
    return i18n.t("mission:saved", {
      title: (updated.data as MissionRead).title,
    });
  return reply || i18n.t("mission:status_done");
}

export function failureText(
  outcome: Extract<Outcome, { type: "failed" }>,
  localNow: string,
) {
  switch (outcome.reason) {
    case "offline":
      return i18n.t("hud:server_unreachable");
    case "limit":
      return i18n.t("director:limit", { date: firstOfNextMonth(localNow) });
    case "commands":
      return outcome.error
        ? commandErrorText(outcome.error)
        : i18n.t("director:failed");
    default:
      return i18n.t("director:failed");
  }
}

/** Shows the result of one answer, and says whether the words are used up. */
export function apply(
  outcome: Outcome,
  before: World,
  navigate: Navigate,
  words: string,
): boolean {
  switch (outcome.type) {
    case "places":
      update({
        phase: "question",
        text: "",
        earlier: [],
        answers: outcome.answers,
        line: outcome.line,
      });
      store.set(lineShownAtAtom, null);
      return true;
    case "done": {
      clearFound();
      if (outcome.batch) {
        const { ids, kinds } = changedMissions(outcome.batch);
        store.set(showOnMapAtom, ids);
        store.set(
          hiddenKindsAtom,
          store.get(hiddenKindsAtom).filter((kind) => !kinds.has(kind)),
        );
        // However it is said, a finished mission has its moment.
        const done = outcome.batch.results.find(
          ({ name }) => name === "complete",
        );
        if (done?.ok)
          store.set(
            completedTitleAtom,
            missionIn(before, done.data)?.title ?? "",
          );
        // Without a way back, such as for an area, Blip's line says enough.
        const { undo } = outcome.batch;
        if (undo || !outcome.reply)
          toastWithUndo(
            noticeForBatch(outcome.batch, before, outcome.reply),
            undo,
          );
        update({ phase: "idle", text: "", earlier: [], answers: [] });
        showLine(outcome.reply || null);
        return true;
      }
      if (outcome.mission_id)
        void navigate({
          to: "/missions/$missionId",
          params: { missionId: outcome.mission_id },
        });
      update({ phase: "idle", text: "", earlier: [], answers: [] });
      showLine(outcome.reply || null);
      return true;
    }
    case "question": {
      clearFound();
      const earlier = [
        ...store.get(directorAtom).earlier,
        { text: words, question: outcome.question },
      ];
      update({
        phase: "question",
        text: "",
        earlier: earlier.slice(-MAX_EARLIER),
        answers: outcome.answers,
        line: outcome.question,
      });
      store.set(lineShownAtAtom, null);
      return true;
    }
    case "list": {
      clearFound();
      store.set(
        hiddenKindsAtom,
        outcome.kind
          ? MISSION_KINDS.filter((kind) => kind !== outcome.kind)
          : [],
      );
      void navigate({ to: "/missions" });
      update({ phase: "idle", text: "", earlier: [], answers: [] });
      showLine(null);
      return true;
    }
    case "failed":
      toastWithUndo(
        failureText(outcome, before.local_now),
        outcome.undo,
        "failed",
      );
      return false;
    case "declined":
    case "cancelled":
      return false;
  }
}

/** Puts the state back as it was before a request that did not settle it. */
function restore(before: DirectorState) {
  update({
    phase: before.phase === "question" ? "question" : "idle",
    earlier: before.earlier,
    answers: before.answers,
    line: before.phase === "question" ? before.line : null,
  });
}

/**
 * Sends one sentence. Returns null when a request is already running, or when
 * Blip may not be asked. `before` is the state the words answer, when a save
 * came first.
 */
export async function runAsk(
  text: string,
  world: World,
  navigate: Navigate,
  before: DirectorState = store.get(directorAtom),
): Promise<Outcome | null> {
  if (busy || !mayAsk()) return null;

  const token = {};
  busy = token;
  const mine = session;
  const controller = new AbortController();
  inflight = controller;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);

  const wasQuestion = before.phase === "question";
  update({ phase: "thinking", text });
  if (!wasQuestion) showLine(null);

  let outcome: Outcome;
  try {
    outcome = await askDirector({
      text,
      earlier: wasQuestion ? before.earlier : [],
      source: "text",
      world,
      signal: controller.signal,
      confirm: confirmPlan(world),
    });
  } finally {
    clearTimeout(timer);
    if (inflight === controller) inflight = null;
  }
  // Reset or sign-out came while we waited: the answer is dropped.
  if (busy !== token || session !== mine) return { type: "cancelled" };
  busy = null;

  if (outcome.type === "cancelled" && timedOut)
    outcome = {
      type: "failed",
      reason: "unavailable",
      error: null,
      undo: null,
    };
  if (outcome.type === "cancelled") return outcome;

  const consumed = apply(outcome, world, navigate, text);
  if (!consumed) restore(before);
  return outcome;
}

/** A tap on an answer. A place is saved first, then its name is asked about. */
export async function runTap(
  tap: Answer["tap"],
  world: World,
  navigate: Navigate,
): Promise<Outcome | null> {
  if (tap.type === "drop_pin") {
    // Drop a pin: the words come back into the field, and the place form opens.
    const first = store.get(directorAtom).earlier[0]?.text ?? null;
    busy = null;
    inflight?.abort();
    store.set(barTextAtom, first);
    store.set(lineShownAtAtom, null);
    update({ phase: "idle", text: "", earlier: [], answers: [], line: null });
    void navigate({ to: "/places/new" });
    return null;
  }
  if (tap.type === "open_found") {
    openFound(tap.place);
    store.set(lineShownAtAtom, null);
    update({ phase: "idle", text: "", earlier: [], answers: [], line: null });
    return null;
  }
  if (busy || !mayAsk()) return null;
  if (tap.type === "say") return runAsk(tap.text, world, navigate);

  const { result } = tap;
  const before = store.get(directorAtom);
  const known = savedPlaces.get(result.osm_id);
  if (known !== undefined) return runAsk(result.name, world, navigate, before);

  const token = {};
  busy = token;
  const mine = session;
  update({ phase: "thinking" });
  const saved = await dispatch(
    "save_place",
    {
      name: result.name,
      category: result.category,
      search_result_id: result.osm_id,
    },
    { source: "text" },
  );
  // Reset or sign-out came first: the save may finish, but nothing is asked after it.
  if (busy !== token || session !== mine) return { type: "cancelled" };
  busy = null;
  if (!saved.ok) {
    restore(before);
    toastWithUndo(commandErrorText(saved.error), null, "failed");
    return null;
  }
  savedPlaces.set(result.osm_id, saved.data.id);
  toastWithUndo(i18n.t("place:saved", { name: saved.data.name }), saved.undo);
  const places = [...world.places, saved.data];
  return runAsk(saved.data.name, { ...world, places }, navigate, before);
}

/**
 * Closes an open question, and forgets the exchange. Cancels a request still running. The
 * places that were found go too, unless one of them was picked.
 */
export function resetDirector({ keepFound = false } = {}) {
  busy = null;
  inflight?.abort();
  inflight = null;
  store.set(directorAtom, EMPTY);
  store.set(lineShownAtAtom, null);
  if (!keepFound) clearFound();
}

/** A sign-in or a sign-out starts from nothing: no question, no late answer, no saved place. */
export function forgetDirector() {
  session += 1;
  savedPlaces.clear();
  resetDirector();
}

subscribeSession(forgetDirector);

export type AiMode =
  "on" | "off_by_you" | "off" | "limit" | Exclude<Connection, "online">;

/**
 * Why the director is or is not available. Also the one place that asks
 * `ai/status/`. `answered` is true once the status has come back.
 */
export function useAiMode(): {
  mode: AiMode;
  enabled: boolean;
  answered: boolean;
} {
  const aiOn = useAtomValue(aiOnAtom);
  const connection = useConnection();
  // No `ai/` route is called while AI is off or the API cannot be reached.
  const status = useQuery({
    ...queries.aiStatus(),
    enabled: aiOn && connection === "online",
  });
  let mode: AiMode = "on";
  // The connection comes first: it also stops everything that is not AI.
  if (connection !== "online") mode = connection;
  else if (!aiOn) mode = "off_by_you";
  else if (status.data?.text === "off") mode = "off";
  else if (status.data?.text === "limit_reached") mode = "limit";
  return { mode, enabled: mode === "on", answered: status.data !== undefined };
}

/** The director: its state, and the three ways to act on it. */
export function useDirector() {
  const world = useWorld();
  const navigate = useNavigate();
  const state = useAtomValue(directorAtom);
  const reset = useCallback(() => resetDirector(), []);
  const ask = useCallback(
    (text: string) => runAsk(text, world, navigate),
    [world, navigate],
  );
  const answer = useCallback(
    (tap: Answer["tap"]) => runTap(tap, world, navigate),
    [world, navigate],
  );
  return { state, ask, answer, reset };
}

/** Whether a result uses up the words in the field. Declined, cancelled and failed keep them. */
export function usesWords(outcome: Outcome | null) {
  return (
    outcome?.type === "done" ||
    outcome?.type === "question" ||
    outcome?.type === "places" ||
    outcome?.type === "list"
  );
}
