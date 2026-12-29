/** Passes the person's words to Blip's own AI, and does what it proposes only when told. */
import { change, doneBefore, unlockArea } from "./changes.ts";
import {
  argumentSentence,
  plain,
  quoted,
  Refusal,
  sentenceFor,
  Unfinished,
} from "./words.ts";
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
  /** Only whether there is one. What it is, the app needs to know. */
  nearby: z.object({}).nullish(),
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

/** Commands about parts of the map that a key may not change. No tool here does them. */
const ON_THE_MAP = ["remove_area", "set_home_area"] as const;
const ONLY_IN_THE_APP =
  "Only the app does this with a part of the map. The person finds a button to unlock one on the map, and all of them in Blip under Settings, Map areas.";
/** The app looks around the person, on their device. An agent never learns where. */
const ONLY_AROUND_THEM =
  "Blip looks for this around the person, on their own device, and nobody else can see where that is. They can ask for it in the app. For a public place by its name, there is search_places.";
type ToolCommand = Exclude<AiCommandName, (typeof ON_THE_MAP)[number]>;
type Plan = Proposal & { name: ToolCommand };
/** A key may ask for the map of a city, and not for the one around a saved place. */
const hasTool = (proposal: Proposal): proposal is Plan =>
  proposal.name === "unlock_area"
    ? typeof proposal.args.place_name === "string"
    : !ON_THE_MAP.some((other) => other === proposal.name);

/**
 * What the tools here are called, for each command that the AI can propose.
 * `arrive` is not one: only the position of the phone says it.
 */
const TOOL_OF: Record<ToolCommand, string> = {
  create_mission: "add_missions",
  update_mission: "update_mission",
  set_days: "set_days",
  delete_mission: "delete_mission",
  create_chapter: "add_chapter",
  update_chapter: "update_chapter",
  move_chapter: "move_chapter",
  delete_chapter: "delete_chapter",
  tick_items: "tick_items",
  save_place: "save_place",
  delete_place: "delete_place",
  start_navigation: "start_mission",
  complete: "complete_mission",
  skip: "skip_mission",
  unlock_area: "unlock_area",
  undo: "undo",
  find_place: "search_places",
  list_missions: "list_missions",
};
const LOOKS = new Set<AiCommandName>(["find_place", "list_missions"]);

/** One proposal, named after the tool that does the same. */
const planned = ({ name, args }: Plan) => ({
  tool: TOOL_OF[name],
  args: name === "unlock_area" ? { name: args.place_name } : args,
  ...(args.use_current_location === true && { problem: ONLY_THE_APP }),
});
const ONLY_THE_APP =
  "Only the app on the phone knows where the person is. They can save the place there, or you find it with search_places.";

/**
 * A plan as calls that the tools here take. New missions go into one call, because only
 * there can one wait for another by its `ref`. Those of a new chapter go into the call
 * that makes it.
 */
function callsFor(changes: readonly Plan[]) {
  const made = changes.filter(({ name }) => name === "create_chapter");
  const newChapters = new Set(made.map(({ args }) => args.ref));
  const isIn = ({ name, args }: Plan, chapter: unknown) =>
    name === "create_mission" && args.chapter_id === chapter;
  const rest = changes.filter(
    ({ name, args }) =>
      name === "create_mission" && !newChapters.has(args.chapter_id ?? null),
  );
  return changes.flatMap((proposal) => {
    const { name, args } = proposal;
    if (name === "create_chapter") {
      const { ref, ...chapter } = args;
      const missions = changes
        .filter((other) => ref !== undefined && isIn(other, ref))
        .map(({ args: { chapter_id: _own, ...mission } }) => mission);
      return [{ tool: TOOL_OF[name], args: { ...chapter, missions } }];
    }
    if (name !== "create_mission") return [planned(proposal)];
    return proposal === rest[0]
      ? [
          {
            tool: TOOL_OF[name],
            args: { missions: rest.map((mission) => mission.args) },
          },
        ]
      : [];
  });
}

/** Said with a plan in which one call points to what another one makes. */
const REFS =
  'Where a call has a ref such as "new-1" that it does not make itself, put the id that the call before it returned.';
const pointsToNew = (changes: readonly Proposal[]) =>
  changes.some(
    ({ name, args }) =>
      (name !== "create_mission" &&
        JSON.stringify([args.after, args.place_id]).includes('"new-')) ||
      (name === "save_place" && "ref" in args),
  );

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

/** The maps of a plan come last: they have no undo, and the rest stands without them. */
async function askForMaps(session: Session, plan: readonly Plan[]) {
  const maps: string[] = [];
  let changed = false;
  for (const { args } of plan) {
    const name = String(args.place_name);
    try {
      maps.push((await unlockArea(session, name)).done);
      changed = true;
    } catch (error) {
      maps.push(`No map of ${quoted(name)}: ${sentenceFor(error)}`);
    }
  }
  return { changed, maps };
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
  const plan = answer.commands.filter(hasTool);
  const looks = plan.filter(({ name }) => LOOKS.has(name));
  const changes = plan.filter(({ name }) => !LOOKS.has(name));
  if (answer.nearby && answer.commands.length === 0)
    return { changed: false, not_here: ONLY_AROUND_THEM };
  // Its sentence says that the map is on its way, and here it is not.
  const wantsMap = plan.length < answer.commands.length;
  if (wantsMap && run)
    throw new Refusal(`Nothing was changed. ${ONLY_IN_THE_APP}`);
  const says = wantsMap
    ? { not_here: ONLY_IN_THE_APP }
    : answer.reply
      ? { says: plain(answer.reply) }
      : {};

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
      ...(wantsMap && says),
      would_do: callsFor(changes),
      next: `Nothing was changed. After a yes to this plan, make these calls. ask_blip with run: true plans again, so it can do something else than this.${pointsToNew(changes) ? ` ${REFS}` : ""}`,
    };

  for (const { name, args } of changes) {
    // The app's own undo takes back the last change, whoever made it, and for good.
    if (name === "undo")
      throw new Refusal(
        "Nothing was changed. This takes something back: call undo, which says first what would be lost.",
      );
    const checked = aiCommandSchemas[name].safeParse(args);
    if (!checked.success) throw new Refusal(argumentSentence(checked.error));
  }
  const maps = changes.filter(({ name }) => name === "unlock_area");
  const rest = changes.filter(({ name }) => name !== "unlock_area");
  try {
    if (rest.length === 0)
      return { ...says, ...(await askForMaps(session, maps)) };
    const done = await change(session, day, call, rest, () =>
      rest.length === 1 ? "Did 1 change." : `Did ${rest.length} changes.`,
    );
    const { maps: said } = await askForMaps(session, maps);
    return { ...says, ...done, ...(said.length > 0 && { maps: said }) };
  } catch (error) {
    if (!(error instanceof Unfinished)) throw error;
    // The same call again would not do the rest: the AI may plan it differently.
    return {
      changed: "unknown",
      done: "Blip's API stopped answering, so a part of this plan may be done, or all of it.",
      would_do: callsFor(changes),
      next: `Look with get_history what is done, and do the rest with these calls. Don't send this to ask_blip again.${pointsToNew(changes) ? ` ${REFS}` : ""}`,
    };
  }
}
