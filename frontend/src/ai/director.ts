/**
 * Sends one sentence to the director, and runs what it proposes. The AI only
 * proposes; every change goes through `dispatch` and `dispatchBatch`.
 */
import { buildSnapshot } from "@/ai/snapshot";
import type { CommandProposal, DirectorReply, EarlierTurn } from "@/ai/types";
import {
  dispatch,
  dispatchBatch,
  type BatchResult,
  type CommandError,
  type CommandInput,
  type UndoHandle,
} from "@/commands";
import aiApi from "@/types/ai/aiApi";
import type { EventSource } from "@/types/event/event";
import { MISSION_KINDS, type MissionKind } from "@/types/mission/mission";
import type { PlaceSearchResult } from "@/types/place/place";
import query from "@/Utils/request/query";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import type { World } from "@/world/types";

export interface Answer {
  label: string;
  /** What a tap does. */
  tap:
    | { type: "say"; text: string }
    | { type: "save_place"; result: PlaceSearchResult }
    | { type: "drop_pin" };
}

export type Outcome =
  | {
      type: "done";
      reply: string;
      mission_id: string | null;
      batch: BatchResult | null;
    }
  | { type: "question"; question: string; answers: Answer[] }
  | { type: "list"; kind: MissionKind | null }
  | { type: "declined" }
  | {
      type: "failed";
      reason: "offline" | "limit" | "unavailable" | "commands";
      error: CommandError | null;
      undo: UndoHandle | null;
    };

const MAX_ANSWERS = 4;
const MAX_PLACE_ANSWERS = 3;
const failed = (reason: "offline" | "limit" | "unavailable"): Outcome => ({
  type: "failed",
  reason,
  error: null,
  undo: null,
});

/**
 * The answers to a question. A `find_place` runs first. A failed search leaves
 * only the last two answers.
 */
async function answersFor(
  question: string,
  options: string[],
  search: CommandProposal | undefined,
  source: Extract<EventSource, "text" | "voice">,
): Promise<Outcome> {
  if (!search)
    return {
      type: "question",
      question,
      answers: options
        .slice(0, MAX_ANSWERS)
        .map((text) => ({ label: text, tap: { type: "say", text } })),
    };
  const last: Answer[] = [
    { label: "director:drop_pin", tap: { type: "drop_pin" } },
    {
      label: "director:nowhere_special",
      tap: { type: "say", text: "director:nowhere_special" },
    },
  ];
  let found: PlaceSearchResult[] = [];
  try {
    const result = await dispatch(
      "find_place",
      search.args as CommandInput<"find_place">,
      { source },
    );
    if (result.ok) found = result.data;
  } catch {
    found = [];
  }
  const places: Answer[] = found.slice(0, MAX_PLACE_ANSWERS).map((result) => ({
    label: result.address ? `${result.name}, ${result.address}` : result.name,
    tap: { type: "save_place", result },
  }));
  return { type: "question", question, answers: [...places, ...last] };
}

/** Maps a failure of the call itself to a reason. */
function reasonFor(error: unknown): "offline" | "limit" | "unavailable" {
  if (error instanceof NetworkError) return "offline";
  if (error instanceof HTTPError && error.errors[0]?.type === "spending_limit")
    return "limit";
  return "unavailable";
}

export async function askDirector(input: {
  text: string;
  earlier: EarlierTurn[];
  source: "text" | "voice";
  world: World;
  signal?: AbortSignal;
}): Promise<Outcome> {
  const snapshot = buildSnapshot(input.world);
  const signal = input.signal ?? new AbortController().signal;
  let answer: DirectorReply;
  try {
    answer = await query(aiApi.command, {
      body: {
        text: input.text,
        earlier: input.earlier,
        snapshot,
        source: input.source,
      },
    })({ signal });
  } catch (error) {
    return failed(reasonFor(error));
  }

  const commands: CommandProposal[] = Array.isArray(answer?.commands)
    ? answer.commands
    : [];
  const reply = typeof answer?.reply === "string" ? answer.reply : "";
  const question =
    typeof answer?.question === "string" && answer.question
      ? answer.question
      : null;
  const options = Array.isArray(answer?.options)
    ? answer.options.filter((item) => typeof item === "string")
    : [];
  if (
    !Array.isArray(answer?.commands) ||
    (!commands.length && !reply && !question)
  )
    return failed("unavailable");

  if (question) {
    const search = commands.find((command) => command.name === "find_place");
    return answersFor(question, options, search, input.source);
  }

  const lists = commands.filter((command) => command.name === "list_missions");
  const rest = commands.filter(
    (command) =>
      command.name !== "find_place" && command.name !== "list_missions",
  );
  if (rest.length === 0 && lists.length > 0) {
    const kind = (lists[0].args as { kind?: unknown }).kind;
    return {
      type: "list",
      kind: MISSION_KINDS.includes(kind as MissionKind)
        ? (kind as MissionKind)
        : null,
    };
  }
  if (rest.length === 0)
    return {
      type: "done",
      reply,
      mission_id: answer.mission_id ?? null,
      batch: null,
    };

  const batch = await dispatchBatch(rest, { source: input.source });
  if (batch.ok)
    return {
      type: "done",
      reply,
      mission_id: answer.mission_id ?? null,
      batch,
    };
  if (
    batch.results.some(
      (result) => !result.ok && result.error.code === "declined",
    )
  )
    return { type: "declined" };
  const first = batch.results.find(
    (result) => !result.ok && result.error.code !== "not_run",
  );
  return {
    type: "failed",
    reason: "commands",
    error: first && !first.ok ? first.error : null,
    undo: batch.undo,
  };
}
