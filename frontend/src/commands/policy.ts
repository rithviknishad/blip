/**
 * Which commands need a yes before they run.
 *
 * Deleting always asks, whoever calls it. `update_mission` and `set_days` ask
 * when the AI changes more than one mission in the same batch. Choosing the home
 * area asks when the AI wants it, because the old one can be removed then. So does
 * moving a chapter, because all its missions move.
 */
import type { CommandName, ValidCommand } from "@/commands/schemas";
import type { EventSource } from "@/types/event/event";

export type ConfirmRule = "never" | "always" | "if_many" | "if_ai";

export const CONFIRM_RULES: Record<CommandName, ConfirmRule> = {
  create_mission: "never",
  update_mission: "if_many",
  set_days: "if_many",
  delete_mission: "always",
  create_chapter: "never",
  update_chapter: "never",
  move_chapter: "if_ai",
  delete_chapter: "always",
  tick_items: "never",
  save_place: "never",
  delete_place: "always",
  start_navigation: "never",
  complete: "never",
  skip: "never",
  arrive: "never",
  unlock_area: "never",
  remove_area: "always",
  set_home_area: "if_ai",
  undo: "never",
  find_place: "never",
  list_missions: "never",
};

/** Commands that only one source may send. The dispatcher refuses the others. */
export const ONLY_FROM: Partial<Record<CommandName, EventSource>> = {
  arrive: "gps",
};

/** Commands that change nothing. They write no event and have no undo. */
export const READ_ONLY_COMMANDS: ReadonlySet<CommandName> = new Set([
  "find_place",
  "list_missions",
]);

/** Sources where the AI chose the command and the user only saw the result. */
const AI_SOURCES: ReadonlySet<EventSource> = new Set([
  "text",
  "voice",
  "suggestion",
]);

export function isAiSource(source: EventSource) {
  return AI_SOURCES.has(source);
}

/**
 * What to ask a yes for: everything the batch would change, as soon as one of its
 * commands needs a yes. So nobody agrees to a plan and gets a skip that it did
 * not show. Empty means: go ahead.
 */
export function changesToConfirm(
  commands: readonly ValidCommand[],
  source: EventSource,
): ValidCommand[] {
  if (commandsNeedingYes(commands, source).length === 0) return [];
  return commands.filter(({ name }) => !READ_ONLY_COMMANDS.has(name));
}

/** The commands of one batch that need a yes by themselves. */
export function commandsNeedingYes(
  commands: readonly ValidCommand[],
  source: EventSource,
): ValidCommand[] {
  const changed = new Set(
    commands.flatMap((command) =>
      command.name === "update_mission" || command.name === "set_days"
        ? [command.args.mission_id]
        : [],
    ),
  );
  return commands.filter((command) => {
    switch (CONFIRM_RULES[command.name]) {
      case "always":
        return true;
      case "if_many":
        return isAiSource(source) && changed.size > 1;
      case "if_ai":
        return isAiSource(source);
      default:
        return false;
    }
  });
}
