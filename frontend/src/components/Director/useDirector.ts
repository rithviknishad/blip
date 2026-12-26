/**
 * The director's one shared state: what it is doing, what it last said and
 * which question is open. Every answer runs here, so the bar and the brief
 * always agree. Packet 1K.
 */
import { askDirector, type Answer, type Outcome } from "@/ai/director";
import type { EarlierTurn } from "@/ai/types";
import { barTextAtom, hiddenKindsAtom, showOnMapAtom } from "@/atoms/hud";
import { aiOnAtom } from "@/atoms/settings";
import { dispatch, type BatchResult } from "@/commands";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import {
  MISSION_KINDS,
  type MissionKind,
  type MissionRead,
} from "@/types/mission/mission";
import { useConnection, type Connection } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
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

/** Set by `ask`, cleared by `reset`. A result only settles the state while it is current. */
let current: object | null = null;
let inflight: AbortController | null = null;

const update = (patch: Partial<DirectorState>) =>
  store.set(directorAtom, (state) => ({ ...state, ...patch }));

const showLine = (line: string | null) => {
  update({ line });
  store.set(lineShownAtAtom, line ? Date.now() : null);
};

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
  const ids: string[] = [];
  const kinds = new Set<MissionKind>();
  for (const result of batch.results) {
    if (!result.ok || !CHANGING.some((name) => name === result.name)) continue;
    const mission = result.data as MissionRead;
    ids.push(mission.id);
    kinds.add(mission.kind);
  }
  return { ids, kinds };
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

function noticeForBatch(batch: BatchResult, before: World, reply: string) {
  const only = batch.results.length === 1 ? batch.results[0] : null;
  if (only?.ok && only.name === "set_days") {
    const mission = only.data as MissionRead;
    return i18n.t("director:days_set", {
      title: mission.title,
      count: daysChanged(before, mission),
    });
  }
  const created = batch.results.filter(
    (r) => r.ok && r.name === "create_mission",
  ).length;
  if (created === 1) return i18n.t("director:added_one");
  if (created > 1) return i18n.t("director:added_many", { count: created });
  return reply;
}

function failureText(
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
function apply(
  outcome: Outcome,
  before: World,
  navigate: Navigate,
  words: string,
): boolean {
  switch (outcome.type) {
    case "done": {
      if (outcome.batch) {
        const { ids, kinds } = changedMissions(outcome.batch);
        store.set(showOnMapAtom, ids);
        store.set(
          hiddenKindsAtom,
          store.get(hiddenKindsAtom).filter((kind) => !kinds.has(kind)),
        );
        const message = noticeForBatch(outcome.batch, before, outcome.reply);
        if (message) toastWithUndo(message, outcome.batch.undo);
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
      toastWithUndo(failureText(outcome, before.local_now), outcome.undo);
      return false;
    case "declined":
    case "cancelled":
      return false;
  }
}

/** Sends one sentence. Returns null when a request is already running. */
export async function runAsk(
  text: string,
  world: World,
  navigate: Navigate,
): Promise<Outcome | null> {
  const before = store.get(directorAtom);
  if (before.phase === "thinking") return null;

  const token = {};
  current = token;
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
    });
  } finally {
    clearTimeout(timer);
    if (inflight === controller) inflight = null;
  }
  if (current !== token) return { type: "cancelled" };
  current = null;

  if (outcome.type === "cancelled" && timedOut)
    outcome = {
      type: "failed",
      reason: "unavailable",
      error: null,
      undo: null,
    };
  if (outcome.type === "cancelled") {
    // Reset ran while we waited, and has already cleared the state.
    return outcome;
  }

  const consumed = apply(outcome, world, navigate, text);
  if (!consumed) {
    // The words stay in the field, and an open question stays open.
    update({
      phase: wasQuestion ? "question" : "idle",
      earlier: before.earlier,
      answers: before.answers,
      line: wasQuestion ? before.line : null,
    });
  }
  return outcome;
}

/** A tap on an answer. A place is saved first, then its name is asked about. */
export async function runTap(
  tap: Answer["tap"],
  world: World,
  navigate: Navigate,
): Promise<Outcome | null> {
  if (tap.type === "say") return runAsk(tap.text, world, navigate);
  if (tap.type === "save_place") {
    const saved = await dispatch(
      "save_place",
      {
        name: tap.result.name,
        category: tap.result.category,
        search_result_id: tap.result.osm_id,
      },
      { source: "text" },
    );
    if (!saved.ok) {
      toastWithUndo(commandErrorText(saved.error), null);
      return null;
    }
    return runAsk(saved.data.name, world, navigate);
  }
  // Drop a pin: the words come back into the field, and the place form opens.
  const first = store.get(directorAtom).earlier[0]?.text ?? null;
  store.set(barTextAtom, first);
  store.set(lineShownAtAtom, null);
  update({ phase: "idle", text: "", earlier: [], answers: [], line: null });
  void navigate({ to: "/places/new" });
  return null;
}

/** Closes an open question, and forgets the exchange. Cancels a request still running. */
export function resetDirector() {
  current = null;
  inflight?.abort();
  inflight = null;
  store.set(directorAtom, EMPTY);
  store.set(lineShownAtAtom, null);
}

export type AiMode =
  "on" | "off_by_you" | "off" | "limit" | Exclude<Connection, "online">;

/** Why the director is or is not available. Also the one place that asks `ai/status/`. */
export function useAiMode(): { mode: AiMode; enabled: boolean } {
  const aiOn = useAtomValue(aiOnAtom);
  const connection = useConnection();
  const status = useQuery({ ...queries.aiStatus(), enabled: aiOn });
  let mode: AiMode = "on";
  if (!aiOn) mode = "off_by_you";
  else if (connection !== "online") mode = connection;
  else if (status.data?.text === "off") mode = "off";
  else if (status.data?.text === "limit_reached") mode = "limit";
  return { mode, enabled: mode === "on" };
}

/** The director: its state, and the three ways to act on it. */
export function useDirector() {
  const world = useWorld();
  const navigate = useNavigate();
  const state = useAtomValue(directorAtom);
  const ask = useCallback(
    (text: string) => runAsk(text, world, navigate),
    [world, navigate],
  );
  const answer = useCallback(
    (tap: Answer["tap"]) => runTap(tap, world, navigate),
    [world, navigate],
  );
  return { state, ask, answer, reset: resetDirector };
}

/** Whether a result uses up the words in the field. Declined, cancelled and failed keep them. */
export function usesWords(outcome: Outcome | null) {
  return (
    outcome?.type === "done" ||
    outcome?.type === "question" ||
    outcome?.type === "list"
  );
}
