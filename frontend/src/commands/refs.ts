/**
 * Lets one request make something and point to it: "post the parcel, then see
 * the gallery" is two new missions, and the second waits for the first.
 *
 * `create_mission`, `create_chapter` and `save_place` may carry a `ref` such as `new-1`. Later
 * commands of the same request may use it where the ID would go. The dispatcher
 * puts the real ID in its place, so no route ever sees a ref.
 */
import { REF, type CommandName, type ValidCommand } from "@/commands/schemas";
import { CommandError } from "@/commands/types";

type Kind = "mission" | "place" | "chapter";

const MAKES: Partial<Record<CommandName, Kind>> = {
  create_mission: "mission",
  create_chapter: "chapter",
  save_place: "place",
};

const isRef = (value: string | null | undefined): value is string =>
  typeof value === "string" && REF.test(value);

/** The refs that a command uses. Only these fields may hold one. */
function refsIn({ name, args }: ValidCommand) {
  if (name !== "create_mission" && name !== "update_mission") return [];
  return [
    ...(args.after ?? []).map((id) => ({ id, kind: "mission", path: "after" })),
    { id: args.place_id, kind: "place", path: "place_id" },
    { id: args.chapter_id, kind: "chapter", path: "chapter_id" },
  ].filter((use) => isRef(use.id)) as {
    id: string;
    kind: Kind;
    path: string;
  }[];
}

function refOf(command: ValidCommand) {
  return "ref" in command.args ? command.args.ref : undefined;
}

/** One entry for each command: an error, or null when its refs make sense. */
export function checkRefs(commands: readonly ValidCommand[]) {
  const made = new Map<string, Kind>();
  return commands.map((command): CommandError | null => {
    const bad = refsIn(command).filter(({ id, kind }) => made.get(id) !== kind);
    if (bad.length > 0)
      return new CommandError("invalid", {
        fields: bad.map(({ id, kind, path }) => ({
          path,
          message: `No earlier command of this request makes a ${kind} called ${id}.`,
        })),
      });
    const ref = refOf(command);
    if (!ref) return null;
    if (made.has(ref))
      return new CommandError("invalid", {
        fields: [{ path: "ref", message: `${ref} is used twice.` }],
      });
    made.set(ref, MAKES[command.name]!);
    return null;
  });
}

/** The command as it is run: real IDs, and no `ref` of its own. */
export function withIds(
  command: ValidCommand,
  ids: ReadonlyMap<string, string>,
): ValidCommand {
  const args: Record<string, unknown> = { ...command.args };
  delete args.ref;
  for (const { path } of refsIn(command)) {
    const value = args[path] as string | string[];
    args[path] = Array.isArray(value)
      ? value.map((id) => ids.get(id) ?? id)
      : (ids.get(value) ?? value);
  }
  return { name: command.name, args } as ValidCommand;
}

/** Remembers the ID of what a command made, for the commands after it. */
export function remember(
  command: ValidCommand,
  data: unknown,
  ids: Map<string, string>,
) {
  const ref = refOf(command);
  if (ref) ids.set(ref, (data as { id: string }).id);
}
