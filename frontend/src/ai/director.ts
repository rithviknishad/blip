/**
 * Sends one sentence to the director, and runs what it proposes. The AI only
 * proposes; every change goes through `dispatch` and `dispatchBatch`.
 */
import { findNearby, lineOf } from "@/ai/nearby/find";
import { showFound, type Found } from "@/ai/nearby/state";
import { lineFor, offersFor, showOffers } from "@/ai/side-missions/offers";
import { buildSnapshot } from "@/ai/snapshot";
import type { CommandProposal, EarlierTurn, NearbyAsk } from "@/ai/types";
import {
  dispatch,
  dispatchBatch,
  type BatchResult,
  type CommandError,
  type CommandInput,
  type Confirm,
  type UndoHandle,
} from "@/commands";
import { distanceText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import aiApi from "@/types/ai/aiApi";
import type { EventSource } from "@/types/event/event";
import { MISSION_KINDS, type MissionKind } from "@/types/mission/mission";
import type { PlaceSearchResult } from "@/types/place/place";
import query from "@/Utils/request/query";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import type { World } from "@/world/types";
import i18n from "i18next";
import { toast } from "sonner";
import { z } from "zod";

export interface Answer {
  /** Finished text, ready to show. */
  label: string;
  /** Other ways to say it aloud, such as "the second one". */
  also?: string[];
  /** What a tap does. `say` sends `text`, which is finished text too. */
  tap:
    | { type: "say"; text: string }
    | { type: "save_place"; result: PlaceSearchResult }
    | { type: "drop_pin" }
    | { type: "open_found"; place: Found };
}

export type Outcome =
  | {
      type: "done";
      reply: string;
      mission_id: string | null;
      batch: BatchResult | null;
    }
  | { type: "question"; question: string; answers: Answer[] }
  /** Places to pick from. Nothing is asked: what they say next is a new request. */
  | { type: "places"; line: string; answers: Answer[] }
  | { type: "list"; kind: MissionKind | null }
  | { type: "declined" }
  /** The caller aborted before the answer came. Nothing was changed. */
  | { type: "cancelled" }
  | {
      type: "failed";
      reason: "offline" | "limit" | "unavailable" | "commands";
      error: CommandError | null;
      undo: UndoHandle | null;
    };

/** The whole answer, checked before anything in it is used. */
const AnswerSchema = z.object({
  commands: z.array(
    z.object({ name: z.string(), args: z.record(z.string(), z.unknown()) }),
  ),
  reply: z.string(),
  question: z.string().nullable(),
  options: z.array(z.string()),
  mission_id: z.string().nullable(),
  free_minutes: z.number().nullish(),
  nearby: z
    .object({
      what: z.string().trim().min(1),
      kinds: z.array(z.string()).min(1),
      words: z.array(z.string()),
    })
    .nullish(),
});

const STOPPED = Symbol("stopped");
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
  const nowhere = i18n.t("director:nowhere_special");
  const last: Answer[] = [
    { label: i18n.t("director:drop_pin"), tap: { type: "drop_pin" } },
    { label: nowhere, tap: { type: "say", text: nowhere } },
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

/**
 * They have time to spare: side missions go on the map as offers. A mission that
 * the answer names stands beside them, instead of a card that would cover them.
 */
async function withOffers(
  answer: { said: number; reply: string; mission_id: string | null },
  { world, mayRun }: Parameters<typeof askDirector>[0],
  signal: AbortSignal,
): Promise<Outcome> {
  const { said, reply, mission_id } = answer;
  const offers = await offersFor(said, { world, ai: true, signal });
  if (signal.aborted) return { type: "cancelled" };
  const named = world.missions.find(({ id }) => id === mission_id);
  const count = offers.length;
  // One short sentence, also when it is spoken.
  let line = lineFor(offers, world);
  if (named && count)
    line = i18n.t("suggest:or", { title: named.title, count });
  else if (named && reply) line = reply;
  if (mayRun && !(await mayRun(line))) return { type: "cancelled" };
  if (count > 0) {
    const also = named?.place_read ? [named.place_read] : [];
    showOffers(offers, world, { by: "me", also });
  }
  return {
    type: "done",
    reply: line,
    mission_id: count > 0 ? null : mission_id,
    batch: null,
  };
}

/** How people say which one. */
const ORDER = ["first", "second", "third", "fourth", "fifth"];
const COUNT = ["one", "two", "three", "four", "five"];

/** The closest places of a kind go on the map, each with its number and its answer. */
async function withFound(
  ask: NearbyAsk,
  { world, mayRun }: Parameters<typeof askDirector>[0],
  signal: AbortSignal,
): Promise<Outcome> {
  const search = await findNearby(ask, world, signal);
  if (signal.aborted) return { type: "cancelled" };
  const { places } = search;
  const { position } = world;
  const line = lineOf(search, ask.what, world);
  if (mayRun && !(await mayRun(line))) return { type: "cancelled" };
  if (places.length === 0)
    return { type: "done", reply: line, mission_id: null, batch: null };
  showFound(places, position);
  const answers = places.map((place, index): Answer => {
    const number = index + 1;
    const far = position && distanceText(metresBetween(position, place));
    return {
      label: `${number}. ${place.name}${far ? `, ${far}` : ""}`,
      also: [ORDER[index]!, COUNT[index]!, `${number}`].flatMap((said) => [
        said,
        `number ${said}`,
      ]),
      tap: { type: "open_found", place },
    };
  });
  return { type: "places", line, answers };
}

/**
 * The map of a city comes along with the plan for it. The plan doesn't wait for it,
 * and stands also when there is no such city, or no room for one more area.
 */
async function unlockAlong(maps: CommandProposal[], source: "text" | "voice") {
  for (const { args } of maps) {
    const unlock = args as CommandInput<"unlock_area">;
    const result = await dispatch("unlock_area", unlock, { source });
    if (result.ok) continue;
    const name = unlock.place_name;
    const failed = name
      ? i18n.t("area:failed_named", { name })
      : i18n.t("area:failed");
    toast.error(result.error.detail ?? failed);
  }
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
  /** Asks for a yes. The default is the app's own dialog. */
  confirm?: Confirm;
  /** Blip's line is known, and nothing has changed yet. A no drops the answer. */
  mayRun?: (line: string) => Promise<boolean>;
}): Promise<Outcome> {
  const snapshot = buildSnapshot(input.world);
  const signal = input.signal ?? new AbortController().signal;
  const stopped = new Promise<typeof STOPPED>((resolve) => {
    if (signal.aborted) resolve(STOPPED);
    signal.addEventListener("abort", () => resolve(STOPPED), { once: true });
  });
  let raw: unknown;
  try {
    const call = query(aiApi.command, {
      body: {
        text: input.text,
        earlier: input.earlier,
        snapshot,
        source: input.source,
      },
    })({ signal });
    // Not every transport stops at once on abort, so the caller's abort wins here.
    call.catch(() => undefined);
    const result = await Promise.race([call, stopped]);
    if (result === STOPPED) return { type: "cancelled" };
    raw = result;
  } catch (error) {
    // Only an abort that the caller asked for is a cancel. Anything else is an outage.
    if (input.signal?.aborted) return { type: "cancelled" };
    return failed(reasonFor(error));
  }

  // Once the answer is here, the commands run to the end, whatever happens to the signal.
  const checked = AnswerSchema.safeParse(raw);
  if (!checked.success) return failed("unavailable");
  const answer = checked.data;
  const commands = answer.commands as CommandProposal[];
  const reply = answer.reply;
  const question = answer.question || null;
  if (!commands.length && answer.nearby)
    return withFound(answer.nearby, input, signal);
  if (!commands.length && !question) {
    const { free_minutes: said, mission_id } = answer;
    if (said != null)
      return withOffers({ said, reply, mission_id }, input, signal);
    if (!reply) return failed("unavailable");
  }
  if (input.mayRun && !(await input.mayRun(question ?? reply)))
    return { type: "cancelled" };

  if (question) {
    const search = commands.find((command) => command.name === "find_place");
    return answersFor(question, answer.options, search, input.source);
  }

  const lists = commands.filter((command) => command.name === "list_missions");
  const rest = commands.filter(
    (command) =>
      command.name !== "find_place" && command.name !== "list_missions",
  );
  if (rest.length === 0 && lists.length > 0) {
    const kind = lists[0].args.kind;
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
      mission_id: answer.mission_id,
      batch: null,
    };

  const { source, confirm } = input;
  const maps = rest.filter(({ name }) => name === "unlock_area");
  const plan = rest.filter(({ name }) => name !== "unlock_area");
  const batch = await dispatchBatch(plan.length ? plan : maps, {
    source,
    confirm,
  });
  if (batch.ok && plan.length) void unlockAlong(maps, source);
  if (batch.ok)
    return {
      type: "done",
      reply,
      mission_id: answer.mission_id,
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
