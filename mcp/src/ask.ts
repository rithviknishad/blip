/** Passes the person's words to Blip's own AI, and does what it proposes only when told. */
import { change, doneBefore } from "./changes.ts";
import { argumentSentence, plain, Refusal } from "./words.ts";
import type { Session } from "./world.ts";
import { buildSnapshot } from "@/ai/snapshot";
import type { EarlierTurn } from "@/ai/types";
import {
  aiCommandSchemas,
  COMMAND_NAMES,
  type AiCommandName,
} from "@/commands/schemas";
import aiApi from "@/types/ai/aiApi";
import { HTTPError } from "@/Utils/request/types";
import { z } from "zod";

/** The whole answer, checked before anything in it is used. */
const Answer = z.object({
  commands: z.array(
    z.object({
      name: z.enum(COMMAND_NAMES),
      args: z.record(z.string(), z.unknown()),
    }),
  ),
  reply: z.string(),
  question: z.string().nullable(),
  options: z.array(z.string()),
});
type Proposal = z.output<typeof Answer>["commands"][number];

const OFF =
  "Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.";
const LIMIT =
  "The budget of Blip's own AI is used up for this month. Work out the changes yourself and use the other tools.";
const FAILED =
  "Blip's own AI gave no answer that can be used. Work out the changes yourself and use the other tools.";

const REPEATED =
  "These words were run already, a moment ago, and not again now. This is what they changed. If something is missing, use the other tools.";

/**
 * What the tools here are called, for each command that the AI can propose.
 * `arrive` is not one: only the position of the phone says it.
 */
const TOOL_OF: Record<AiCommandName, string> = {
  create_mission: "add_missions",
  update_mission: "update_mission",
  set_days: "set_days",
  delete_mission: "delete_mission",
  save_place: "save_place",
  delete_place: "delete_place",
  start_navigation: "start_mission",
  complete: "complete_mission",
  skip: "skip_mission",
  undo: "undo",
  find_place: "search_places",
  list_missions: "list_missions",
};
const LOOKS = new Set<AiCommandName>(["find_place", "list_missions"]);

/** One proposal, named after the tool that does the same. */
const planned = ({ name, args }: Proposal) => ({ tool: TOOL_OF[name], args });

async function answerTo(
  session: Session,
  text: string,
  earlier: EarlierTurn[],
  snapshot: ReturnType<typeof buildSnapshot>,
) {
  const status = await session.api.call(aiApi.status);
  if (status.text === "off") throw new Refusal(OFF);
  if (status.text === "limit_reached") throw new Refusal(LIMIT);
  let raw: unknown;
  try {
    raw = await session.api.call(aiApi.command, {
      body: { text, earlier, snapshot, source: "text" },
    });
  } catch (error) {
    const type = error instanceof HTTPError ? error.errors[0]?.type : undefined;
    if (type === "spending_limit") throw new Refusal(LIMIT);
    if (type === "provider_unavailable") throw new Refusal(FAILED);
    throw error;
  }
  const answer = Answer.safeParse(raw);
  if (!answer.success) throw new Refusal(FAILED);
  return answer.data;
}

export async function askBlip(
  {
    text,
    earlier,
    run,
  }: { text: string; earlier: EarlierTurn[]; run: boolean },
  session: Session,
): Promise<object> {
  const day = await session.day();
  const call = { tool: "ask_blip", args: { text, earlier } };
  // The AI may plan it differently the second time, so a repeat does not ask it again.
  const before = run ? doneBefore(session, day, call, REPEATED) : null;
  if (before) return before;
  const answer = await answerTo(session, text, earlier, buildSnapshot(day));
  const looks = answer.commands.filter(({ name }) => LOOKS.has(name));
  const changes = answer.commands.filter(({ name }) => !LOOKS.has(name));
  const says = answer.reply ? { says: plain(answer.reply) } : {};

  if (answer.question)
    return {
      changed: false,
      question: plain(answer.question),
      options: answer.options.map(plain),
      next: 'Ask the person. Then call ask_blip with their answer as "text", and this text and question in "earlier".',
      ...(looks.length > 0 && { look_first: looks.map(planned) }),
    };
  if (changes.length === 0)
    return {
      changed: false,
      ...says,
      ...(looks.length > 0 && { look_first: looks.map(planned) }),
    };
  if (!run)
    return {
      changed: false,
      would_do: changes.map(planned),
      next: "Nothing was changed. Make these changes with the tools named here, or call ask_blip again with run: true.",
    };

  for (const { name, args } of changes) {
    const checked = aiCommandSchemas[name].safeParse(args);
    if (!checked.success) throw new Refusal(argumentSentence(checked.error));
  }
  return {
    ...says,
    ...(await change(
      session,
      day,
      call,
      changes,
      () =>
        `Did ${changes.length === 1 ? "1 change" : `${changes.length} changes`}.`,
    )),
  };
}
