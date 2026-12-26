/**
 * The single write path. Every change to a place or a mission, from a form, a
 * tap, the AI or the GPS, is a command that goes through here:
 *
 * 1. check the arguments against the schema
 * 2. ask for a yes where `policy.ts` says so
 * 3. add the `Blip-*` headers and call the route through the outbox
 * 4. bring the query cache up to date
 * 5. return the result with an `undo` handle
 */
import type { OutgoingWrite } from "@/commands/outbox/types";
import { commandsNeedingYes, isAiSource, ONLY_FROM } from "@/commands/policy";
import { checkRefs, remember, withIds } from "@/commands/refs";
import { registry, undoEvent } from "@/commands/registry";
import {
  aiCommandSchemas,
  commandSchemas,
  type Command,
  type CommandInput,
  type CommandName,
  type ValidCommand,
} from "@/commands/schemas";
import {
  CommandError,
  type BatchResult,
  type CommandContext,
  type CommandResult,
  type DispatchDeps,
  type DispatchOptions,
  type UndoHandle,
} from "@/commands/types";
import { LocationError } from "@/lib/geolocation";
import type { EventRead, EventSource } from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import query from "@/Utils/request/query";
import { HTTPError, NetworkError } from "@/Utils/request/types";

/** What a caller may pass. The AI's proposals are checked, not trusted. */
type LooseCommand = Command | { name: string; args: unknown };

/** How long a create that got no answer is remembered. */
const UNCONFIRMED_MS = 5 * 60_000;

function validate(
  { name, args }: LooseCommand,
  source: EventSource,
): ValidCommand | CommandError {
  // The AI is held to the schemas it was given, which hide some things.
  const schemas = isAiSource(source) ? aiCommandSchemas : commandSchemas;
  if (!Object.hasOwn(schemas, name))
    return new CommandError("invalid", { detail: `Unknown command: ${name}` });
  const only = ONLY_FROM[name as CommandName];
  if (only && only !== source)
    return new CommandError("invalid", { detail: `${name} needs ${only}` });
  const result = schemas[name as CommandName].safeParse(args);
  if (result.success) return { name, args: result.data } as ValidCommand;
  return new CommandError("invalid", {
    fields: result.error.issues.map(({ path, message }) => ({
      path: path.join("."),
      message,
    })),
    cause: result.error,
  });
}

function toCommandError(error: unknown): CommandError {
  if (error instanceof CommandError) return error;
  if (error instanceof NetworkError)
    return new CommandError("offline", { cause: error });
  if (error instanceof LocationError)
    return new CommandError(
      error.code === "denied" ? "location_denied" : "location_unavailable",
      { cause: error },
    );
  if (error instanceof HTTPError) {
    if (error.status === 401)
      return new CommandError("session_ended", { cause: error });
    return new CommandError(error.status === 404 ? "not_found" : "server", {
      detail: error.errors[0]?.msg,
      fields: error.errors.flatMap(({ loc, msg }) =>
        loc?.length ? [{ path: loc.join("."), message: msg }] : [],
      ),
      cause: error,
    });
  }
  if (error instanceof Error && error.message.startsWith("not implemented"))
    return new CommandError("not_implemented", { cause: error });
  return new CommandError("unknown", { cause: error });
}

interface SentWrite {
  command_id: string;
  occurred_at: string;
}

/** Hands out the IDs of one command, in a fixed order. */
interface IdSource {
  next: () => string;
  /** When the command was first tried, in milliseconds. */
  at: number;
}

export function createDispatcher(deps: DispatchDeps) {
  /**
   * Creates that were sent without getting an answer. If the user tries the
   * same thing again, the same IDs are used, so the server can tell that it is
   * a repeat and nothing is created twice.
   */
  const unconfirmed = new Map<string, { ids: string[]; at: number }>();

  function idsFor(command: ValidCommand) {
    const creates =
      command.name === "create_mission" ||
      (command.name === "save_place" && !command.args.place_id);
    const now = deps.now().getTime();
    const key = JSON.stringify(command);
    const saved = unconfirmed.get(key);
    unconfirmed.delete(key);
    const earlier = saved && now - saved.at < UNCONFIRMED_MS ? saved : null;

    const at = earlier?.at ?? now;
    const reuse = [...(earlier?.ids ?? [])];
    const used: string[] = [];
    const next = () => {
      const id = reuse.shift() ?? deps.newId();
      used.push(id);
      return id;
    };
    const remember = () => {
      if (creates) unconfirmed.set(key, { ids: used, at });
    };
    return { next, at, remember };
  }

  /** The context of one command. Successful writes are added to `sent`. */
  function contextFor(
    { next, at }: IdSource,
    batch_id: string,
    source: EventSource,
    sent: SentWrite[],
  ): CommandContext {
    return {
      deps,
      newId: next,
      async write(route, { pathParams, body } = {}) {
        const command_id = next();
        // One millisecond apart, so the events of a command keep their order.
        const occurred_at = new Date(at + sent.length).toISOString();
        const response = await deps.outbox.send<(typeof route)["TRes"]>({
          command_id,
          method: route.method as OutgoingWrite["method"],
          path: route.path,
          pathParams,
          body,
          headers: {
            "Blip-Command-Id": command_id,
            "Blip-Batch-Id": batch_id,
            "Blip-Source": source,
            "Blip-Occurred-At": occurred_at,
          },
        });
        sent.push({ command_id, occurred_at });
        return response;
      },
    };
  }

  /** The answer to a write does not name its event, so it is looked up. */
  async function findEvent({ command_id, occurred_at }: SentWrite) {
    // One second earlier, in case `since` leaves out the instant itself.
    const since = new Date(Date.parse(occurred_at) - 1000).toISOString();
    const events = await query.all(eventApi.list, { queryParams: { since } })();
    const event = events.find((item) => item.command_id === command_id);
    if (!event) throw new CommandError("not_found");
    return event;
  }

  /** `batch` reverts all commands of the request, `event` only these writes. */
  function undoHandle(
    sent: readonly SentWrite[],
    scope: "event" | "batch",
    source: EventSource,
  ): UndoHandle | null {
    const newestFirst = sent.toReversed();
    if (newestFirst.length === 0) return null;
    return async () => {
      const batch_id = deps.newId();
      const base = { name: "undo", batch_id, undo: null } as const;
      const ids = { next: deps.newId, at: deps.now().getTime() };
      const context = contextFor(ids, batch_id, source, []);
      try {
        const undone: EventRead[] = [];
        for (const write of scope === "batch"
          ? newestFirst.slice(0, 1)
          : newestFirst) {
          const event = await findEvent(write);
          undone.push(...(await undoEvent(context, event.id, scope)));
        }
        return { ...base, ok: true, data: undone };
      } catch (error) {
        return { ...base, ok: false, error: toCommandError(error) };
      }
    };
  }

  async function runOne(
    command: ValidCommand,
    batch_id: string,
    source: EventSource,
    batchWrites: SentWrite[],
  ): Promise<CommandResult> {
    const { name } = command;
    const ids = idsFor(command);
    const sent: SentWrite[] = [];
    const context = contextFor(ids, batch_id, source, sent);
    // The registry pairs each name with a runner for its own arguments.
    const run = registry[name] as (
      args: unknown,
      context: CommandContext,
    ) => Promise<never>;

    let outcome: { ok: true; data: never } | { ok: false; error: CommandError };
    try {
      outcome = { ok: true, data: await run(command.args, context) };
    } catch (error) {
      if (error instanceof NetworkError) ids.remember();
      outcome = { ok: false, error: toCommandError(error) };
    }
    const undoable = name === "undo" ? [] : sent;
    batchWrites.push(...undoable);
    const undo = undoHandle(undoable, "event", source);
    return { name, batch_id, undo, ...outcome };
  }

  /**
   * Runs the commands of one request in order, with one shared undo. Nothing
   * runs if any of them is invalid or if the user says no. After a failure the
   * rest is not run, and what was done so far can still be undone.
   */
  async function dispatchBatch(
    commands: readonly LooseCommand[],
    { source = "form", confirm = deps.confirm }: DispatchOptions = {},
  ): Promise<BatchResult> {
    const batch_id = deps.newId();
    const notDone = (name: string, error: CommandError): CommandResult => ({
      name: name as CommandName,
      batch_id,
      ok: false,
      error,
      undo: null,
    });
    const refuse = (
      errorFor: (index: number) => CommandError,
    ): BatchResult => ({
      batch_id,
      ok: false,
      undo: null,
      results: commands.map(({ name }, index) =>
        notDone(name, errorFor(index)),
      ),
    });

    const checked = commands.map((command) => validate(command, source));
    const valid = checked.filter(
      (item): item is ValidCommand => !(item instanceof CommandError),
    );
    // Refs are checked once every command has the right shape.
    const problems =
      valid.length < checked.length
        ? checked.map((item) => (item instanceof CommandError ? item : null))
        : checkRefs(valid);
    if (problems.some(Boolean))
      return refuse((index) => problems[index] ?? new CommandError("not_run"));

    const asking = commandsNeedingYes(valid, source);
    if (asking.length > 0 && !(await confirm({ commands: asking, source })))
      return refuse(() => new CommandError("declined"));

    const batchWrites: SentWrite[] = [];
    const results: CommandResult[] = [];
    const made = new Map<string, string>();
    for (const command of valid) {
      if (results.some((result) => !result.ok)) {
        results.push(notDone(command.name, new CommandError("not_run")));
        continue;
      }
      const ready = withIds(command, made);
      const result = await runOne(ready, batch_id, source, batchWrites);
      if (result.ok) remember(command, result.data, made);
      results.push(result);
    }
    return {
      batch_id,
      ok: results.every((result) => result.ok),
      results,
      undo: undoHandle(batchWrites, "batch", source),
    };
  }

  /** Runs one command. */
  async function dispatch<Name extends CommandName>(
    name: Name,
    args: CommandInput<Name>,
    options?: DispatchOptions,
  ): Promise<CommandResult<Name>> {
    const { results, undo } = await dispatchBatch([{ name, args }], options);
    // One command can send several writes, so its undo is the batch's undo.
    return { ...results[0], undo } as CommandResult<Name>;
  }

  return { dispatch, dispatchBatch };
}

export type Dispatcher = ReturnType<typeof createDispatcher>;
