import type { Outbox } from "@/commands/outbox/types";
import type {
  CommandArgs,
  CommandName,
  ValidCommand,
} from "@/commands/schemas";
import type {
  DerivedStatus,
  DerivedWorld,
  DeriveWorldInput,
} from "@/engine/types";
import type { AreaRead } from "@/types/area/area";
import type { ChapterMoved, ChapterRead } from "@/types/chapter/chapter";
import type { EventRead, EventSource } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type {
  Coordinates,
  PlaceRead,
  PlaceSearchResult,
} from "@/types/place/place";
import type { ApiRoute } from "@/Utils/request/types";
import type { QueryClient } from "@tanstack/react-query";

/** What each command returns when it worked. */
export interface CommandData {
  create_mission: MissionRead;
  update_mission: MissionRead;
  set_days: MissionRead;
  delete_mission: null;
  create_chapter: ChapterRead;
  update_chapter: ChapterRead;
  move_chapter: ChapterMoved;
  delete_chapter: null;
  /** What has the list. */
  tick_items: MissionRead | ChapterRead;
  save_place: PlaceRead;
  delete_place: null;
  start_navigation: { event: EventRead; directions_url: string | null };
  complete: EventRead;
  skip: EventRead;
  arrive: EventRead;
  /** The areas that were asked for. Most are not ready yet. */
  unlock_area: AreaRead[];
  remove_area: null;
  /** The new home, which can lie on several cells. */
  set_home_area: AreaRead[];
  /** The events that were undone. */
  undo: EventRead[];
  find_place: PlaceSearchResult[];
  list_missions: { mission: MissionRead; derived: DerivedStatus }[];
}

export type CommandErrorCode =
  /** The arguments break the schema. Nothing was sent. */
  | "invalid"
  /** The user said no. Nothing was sent. */
  | "declined"
  | "offline"
  | "session_ended"
  /** The device would not say where it is. */
  | "location_denied"
  | "location_unavailable"
  /** A mission, place, search result or event that is not there. */
  | "not_found"
  /** The mission has no turn that this could count for. */
  | "no_occurrence"
  | "nothing_to_undo"
  | "not_implemented"
  /** The server refused. `detail` holds its sentence. */
  | "server"
  /** An earlier command of the batch failed, so this one did not run. */
  | "not_run"
  | "unknown";

export class CommandError extends Error {
  readonly code: CommandErrorCode;
  /** One plain sentence from the server, when there is one. */
  readonly detail: string | undefined;
  /** Problems with single arguments. `message` is a translation key or a server sentence. */
  readonly fields: readonly { path: string; message: string }[];

  constructor(
    code: CommandErrorCode,
    options: {
      detail?: string;
      fields?: { path: string; message: string }[];
      cause?: unknown;
    } = {},
  ) {
    super(options.detail ?? code, { cause: options.cause });
    this.name = "CommandError";
    this.code = code;
    this.detail = options.detail;
    this.fields = options.fields ?? [];
  }
}

/** Reverts everything the command, or the whole batch, has changed. */
export type UndoHandle = () => Promise<CommandResult<"undo">>;

export type CommandResult<Name extends CommandName = CommandName> = {
  name: Name;
  batch_id: string;
  /** Null when nothing was changed. */
  undo: UndoHandle | null;
} & (
  { ok: true; data: CommandData[Name] } | { ok: false; error: CommandError }
);

export interface BatchResult {
  batch_id: string;
  /** True when every command worked. */
  ok: boolean;
  /** One for each command, in the same order. */
  results: CommandResult[];
  /** Reverts the whole batch, also when only a part of it worked. */
  undo: UndoHandle | null;
}

export interface ConfirmRequest {
  /** Only the commands that need the yes. */
  commands: readonly ValidCommand[];
  source: EventSource;
}
export type Confirm = (request: ConfirmRequest) => Promise<boolean>;

export interface DispatchOptions {
  source?: EventSource;
  /** Asks the user. The default is the app's own dialog. */
  confirm?: Confirm;
}

/** Everything the dispatcher needs from outside, so tests can replace it. */
export interface DispatchDeps {
  queryClient: QueryClient;
  outbox: Outbox;
  confirm: Confirm;
  /** Where the device is. Rejects with a `LocationError`. */
  locate: () => Promise<Coordinates>;
  /**
   * The centre of the map, to rank search results. Never the position of the
   * user. Null while there is no map.
   */
  searchNear: () => Coordinates | null;
  openDirections: (url: string) => void;
  /** Hears of every request that ran, once. */
  onDone?: (batch: BatchResult) => void;
  deriveWorld: (input: DeriveWorldInput) => DerivedWorld;
  now: () => Date;
  newId: () => string;
}

/** What one running command may use. */
export interface CommandContext {
  deps: DispatchDeps;
  /** Sends a write with the `Blip-*` headers of this batch. */
  write: <Route extends ApiRoute & { write: true }>(
    route: Route,
    request?: { pathParams?: Record<string, string>; body?: Route["TBody"] },
  ) => Promise<Route["TRes"]>;
  newId: () => string;
}

export type CommandRunner<Name extends CommandName> = (
  args: CommandArgs<Name>,
  context: CommandContext,
) => Promise<CommandData[Name]>;
