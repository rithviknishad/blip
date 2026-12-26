/** Which answers of the director are a new plan for the day. Packet 2C. */
import type { ValidCommand } from "@/commands";

/** The fields of a mission that hold a time. Its first start, or its last end. */
export const TIME_FIELDS = [
  "starts_on",
  "due_on",
  "window_start",
  "window_end",
] as const;

function movesTime({ name, args }: ValidCommand) {
  if (name === "set_days") return true;
  return (
    name === "update_mission" &&
    TIME_FIELDS.some((field) => args[field] !== undefined)
  );
}

/** True for two or more commands that move a time of missions that exist. */
export function isReplan(commands: readonly ValidCommand[]) {
  return commands.filter(movesTime).length > 1;
}
