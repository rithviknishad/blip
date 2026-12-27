/** What the server says. Where the app has words for something, these are the app's. */
import type { CommandError } from "@/commands/types";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import type { z } from "zod";
import chapter from "../../frontend/public/locale/en/chapter.json";
import common from "../../frontend/public/locale/en/common.json";
import mission from "../../frontend/public/locale/en/mission.json";
import place from "../../frontend/public/locale/en/place.json";

const TEXTS: Record<string, unknown> = {
  chapter,
  common,
  mission,
  place,
};

/** The app's text for a key such as `mission:status_done`, or the key itself. */
export function text(key: string, values: Record<string, unknown> = {}) {
  const [space = "", path = ""] = key.split(":");
  const found = path
    .split(".")
    .reduce<unknown>(
      (node, name) => (node as Record<string, unknown> | undefined)?.[name],
      TEXTS[space],
    );
  if (typeof found !== "string") return key;
  return found.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(values[name] ?? ""),
  );
}

/**
 * A title or a name as agents get it: one line, without characters that a person can't
 * see. Two of those stay, because some scripts can't be written without them.
 */
export function plain(value: string) {
  return value
    .replace(/[^\S ]|[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, (char) =>
      char === "\u200c" || char === "\u200d" ? char : " ",
    )
    .replace(/ {2,}/g, " ")
    .trim();
}

export const quoted = (value: string) => `"${plain(value)}"`;

/** Something that the agent can put right. The message is one sentence that says how. */
export class Refusal extends Error {}

/** A change that got no answer, so nobody here knows how much of it is done. */
export class Unfinished extends Refusal {}

export const WRONG_KEY =
  "This key is wrong or was ended. The person can make a new one in Blip, under Settings, Agents.";
const READ_ONLY =
  "This key may only read. The person can make one that may change things in Blip, under Settings, Agents.";
const NO_ANSWER =
  "Blip's API did not answer. Try the same call again in a minute. A change that went through is not made twice within 10 minutes.";

/** One sentence for whatever went wrong. */
export function sentenceFor(error: unknown): string {
  if (error instanceof Refusal) return error.message;
  if (error instanceof NetworkError) return NO_ANSWER;
  if (error instanceof HTTPError) {
    const [first] = error.errors;
    if (error.status === 401) return WRONG_KEY;
    if (error.status === 403) return READ_ONLY;
    if (error.status >= 500 || !first) return NO_ANSWER;
    return first.loc?.length
      ? `${first.loc.join(".")}: ${first.msg}`
      : first.msg;
  }
  return "Something broke in Blip's MCP server. Tell the person, and try something else.";
}

/** Whether the API may have done it, although it did not say so. */
export function noAnswerTo({ code, cause }: CommandError) {
  if (code === "offline" || code === "unknown") return true;
  // Its own errors say what went wrong. One without words comes from something in between.
  return (
    cause instanceof HTTPError &&
    cause.status >= 500 &&
    cause.errors.length === 0
  );
}

/** The same for a command that did not work. */
export function commandSentence(error: CommandError): string {
  switch (error.code) {
    case "offline":
      return NO_ANSWER;
    case "session_ended":
      return WRONG_KEY;
    case "invalid":
      return (
        error.fields.map(
          ({ path, message }) => `${path}: ${text(message)}`,
        )[0] ?? "That command doesn't fit."
      );
    case "declined":
      return "This deletes something, which needs a yes from the person: use delete_mission, delete_chapter or delete_place.";
    case "location_denied":
    case "location_unavailable":
      return "Only the app on the phone knows where the person is. Use search_places and save_place.";
    case "not_found":
      return "That is not there. It may be deleted: look again with get_day, list_missions or get_chapter.";
    case "no_occurrence":
      return "This mission has nothing to do today. Give the date it counts for as occurrence_date.";
    case "server":
      return sentenceFor(error.cause);
    default:
      return error.detail ?? text(`common:errors.${error.code}`);
  }
}

/** The first problem with the arguments of a call, such as "missions.0.kind is missing." */
export function argumentSentence({ issues }: z.ZodError): string {
  const [issue] = issues;
  if (!issue) return "The arguments don't fit.";
  const at = issue.path.join(".");
  if (issue.code === "unrecognized_keys")
    return `There is no argument ${[...issue.path, issue.keys[0]].join(".")}.`;
  if (issue.code === "invalid_type" && issue.input === undefined)
    return `${at || "An argument"} is missing.`;
  const isId =
    issue.message === "common:validation.id" ||
    (issue.code === "invalid_format" && issue.format === "uuid");
  const message = isId ? "Use an id that Blip gave you." : text(issue.message);
  return at ? `${at}: ${message}` : message;
}
