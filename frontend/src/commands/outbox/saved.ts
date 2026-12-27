/**
 * What a change does to the lists that are saved on the device, as the server
 * would do it. Pure. It gives the answer to a write that has not been sent yet,
 * and brings the lists up to date after one that has.
 *
 * The rules are those of docs/contracts/README.md. Doing a change twice gives
 * the same lists as doing it once, because a list that is loaded while an
 * answer is on its way may hold the change already.
 */
import type { OutgoingWrite } from "@/commands/outbox/types";
import { addDays } from "@/engine/time";
import type {
  ChapterCreate,
  ChapterMove,
  ChapterMoved,
  ChapterRead,
  ChapterUpdate,
} from "@/types/chapter/chapter";
import chapterApi from "@/types/chapter/chapterApi";
import type {
  ChecklistItem,
  ChecklistItemWrite,
  TickRequest,
} from "@/types/checklist";
import type {
  EventRead,
  EventSource,
  EventVerb,
  RecordEvent,
  UndoResponse,
} from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import type {
  MissionCreate,
  MissionRead,
  MissionSetDays,
  MissionUpdate,
} from "@/types/mission/mission";
import missionApi from "@/types/mission/missionApi";
import type { PlaceRead, PlaceUpdate } from "@/types/place/place";
import placeApi from "@/types/place/placeApi";

/** The lists, newest first. One that has not loaded is not there. */
export interface Saved {
  places?: PlaceRead[];
  missions?: MissionRead[];
  chapters?: ChapterRead[];
  events?: EventRead[];
}
export type Kind = keyof Saved;
export const KINDS: readonly Kind[] = [
  "places",
  "missions",
  "chapters",
  "events",
];

/** How things were before a write, for its undo. The server never tells. */
export interface Before {
  place?: PlaceRead;
  mission?: MissionRead;
  chapter?: ChapterRead;
  /** Missions that lost their place or their chapter when it was deleted. */
  unlinked?: string[];
  /** Missions that moved along with their chapter. */
  moved?: MissionRead[];
}

export interface Change {
  write: OutgoingWrite;
  before: Before;
  /** Undo only: the changes it takes back, newest first, if they are known. */
  undoes?: Change[];
}

const ROUTES = {
  [`POST ${placeApi.create.path}`]: "create_place",
  [`PATCH ${placeApi.update.path}`]: "update_place",
  [`DELETE ${placeApi.delete.path}`]: "delete_place",
  [`POST ${missionApi.create.path}`]: "create_mission",
  [`PATCH ${missionApi.update.path}`]: "update_mission",
  [`DELETE ${missionApi.delete.path}`]: "delete_mission",
  [`POST ${missionApi.setDays.path}`]: "set_days",
  [`POST ${missionApi.tick.path}`]: "tick_mission",
  [`POST ${missionApi.record.path}`]: "record",
  [`POST ${chapterApi.create.path}`]: "create_chapter",
  [`PATCH ${chapterApi.update.path}`]: "update_chapter",
  [`DELETE ${chapterApi.delete.path}`]: "delete_chapter",
  [`POST ${chapterApi.tick.path}`]: "tick_chapter",
  [`POST ${chapterApi.move.path}`]: "move_chapter",
  [`POST ${eventApi.undo.path}`]: "undo",
} as const;
type Action = (typeof ROUTES)[string];

export function actionOf({ method, path }: OutgoingWrite): Action {
  const action = (ROUTES as Record<string, Action | undefined>)[
    `${method} ${path}`
  ];
  if (!action) throw new Error(`The outbox does not know ${method} ${path}`);
  return action;
}

/** What a write is about, such as a mission. An undo is about an event. */
export function targetOf({ pathParams, body }: OutgoingWrite): string {
  return pathParams?.id ?? (body as { id: string }).id;
}

/** The list with what a write is about. */
const listOf = (action: Action) =>
  action.endsWith("place")
    ? "places"
    : action.endsWith("chapter")
      ? "chapters"
      : "missions";

/** The lists that have to be loaded again after a write. */
export function touchedBy(write: OutgoingWrite): readonly Kind[] {
  const action = actionOf(write);
  if (action === "record") return ["events"];
  if (action === "undo") return KINDS;
  if (action === "delete_place") return ["places", "missions", "events"];
  if (action === "delete_chapter" || action === "move_chapter")
    return ["chapters", "missions", "events"];
  return [listOf(action), "events"];
}

const VERBS: Record<Exclude<Action, "record">, EventVerb> = {
  create_place: "created",
  create_mission: "created",
  update_place: "updated",
  update_mission: "updated",
  create_chapter: "created",
  update_chapter: "updated",
  delete_chapter: "deleted",
  move_chapter: "updated",
  tick_mission: "updated",
  tick_chapter: "updated",
  set_days: "updated",
  delete_place: "deleted",
  delete_mission: "deleted",
  undo: "undone",
};

export function verbOf(write: OutgoingWrite): EventVerb {
  const action = actionOf(write);
  return action === "record" ? (write.body as RecordEvent).verb : VERBS[action];
}

const NEW_PLACE = {
  aliases: [],
  arrival_radius_m: 100,
  category: "other",
  opening_rules: [],
  notes: "",
} satisfies Partial<PlaceRead>;

const NEW_MISSION = {
  place: null,
  ends_on: null,
  due_on: null,
  window_start: null,
  window_end: null,
  recurrence: { type: "once" },
  after: [],
  estimate_minutes: null,
  notes: "",
  overrides: [],
  chapter: null,
  optional: false,
  checklist: [],
} satisfies Partial<MissionRead>;

const NEW_CHAPTER = {
  ends_on: null,
  focused_at: null,
  ended_at: null,
  checklist: [],
} satisfies Partial<ChapterRead>;

/* Lists ----------------------------------------------------------------- */

function put<Row extends { id: string }>(rows: Row[] | undefined, row: Row) {
  return rows?.some(({ id }) => id === row.id)
    ? rows.map((old) => (old.id === row.id ? row : old))
    : rows && [row, ...rows];
}

const without = <Row extends { id: string }>(
  rows: Row[] | undefined,
  id: string,
) => rows?.filter((row) => row.id !== id);

/** Without the fields that were not sent. */
function sent<Body extends object>(body: unknown) {
  return Object.fromEntries(
    Object.entries(body as Body).filter(([, value]) => value !== undefined),
  ) as Partial<Body>;
}

const occurredAt = (write: OutgoingWrite) => write.headers["Blip-Occurred-At"];
export const batchOf = (write: OutgoingWrite) =>
  write.headers["Blip-Batch-Id"] ?? null;

/**
 * The event of a write. Until the server has given it an ID, it has the ID of
 * its command.
 */
function eventOf(write: OutgoingWrite, fields: Partial<EventRead>): EventRead {
  return {
    id: write.command_id,
    verb: verbOf(write),
    mission: null,
    place: null,
    chapter: null,
    occurrence_date: null,
    occurred_at: occurredAt(write),
    source: write.headers["Blip-Source"] as EventSource,
    command_id: write.command_id,
    batch_id: batchOf(write),
    reverts: null,
    created_date: occurredAt(write),
    ...fields,
  };
}

/** One event for each command, however often it is told. */
function told(saved: Saved, event: EventRead, byServer = false): Saved {
  const { events } = saved;
  const known = events?.some((old) => old.command_id === event.command_id);
  return {
    ...saved,
    events: !known
      ? events && [event, ...events]
      : byServer
        ? events?.map((old) =>
            old.command_id === event.command_id ? event : old,
          )
        : events,
  };
}

function withDays(old: MissionRead, days: MissionRead["overrides"]) {
  const dates = new Set(days.map(({ date }) => date));
  return [
    ...old.overrides.filter(({ date }) => !dates.has(date)),
    ...days,
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** A list that is sent, with the ticks of the items that were there. */
function withTicks(
  sent: readonly ChecklistItemWrite[],
  old: readonly ChecklistItem[] = [],
): ChecklistItem[] {
  const ticks = new Map(old.map(({ id, ticked_for }) => [id, ticked_for]));
  return sent.map(({ id, text }) => ({
    id,
    text,
    ticked_for: ticks.get(id) ?? null,
  }));
}

/** The items of `old` with the ticks that a request sets or takes off. */
function ticked(old: readonly ChecklistItem[] = [], body: unknown) {
  const { items, ticked_for } = body as TickRequest;
  return old.map((item) =>
    items.includes(item.id) ? { ...item, ticked_for } : item,
  );
}

const moveDate = <Day extends string | null>(date: Day, days: number) =>
  (date && addDays(date, days)) as Day;

function moveMission(mission: MissionRead, days: number): MissionRead {
  return {
    ...mission,
    starts_on: moveDate(mission.starts_on, days),
    ends_on: moveDate(mission.ends_on, days),
    due_on: moveDate(mission.due_on, days),
    overrides: mission.overrides.map((day) => ({
      ...day,
      date: moveDate(day.date, days),
    })),
  };
}

/* Doing ----------------------------------------------------------------- */

/** How things are now, for the undo of a write that is about to happen. */
export function beforeOf(saved: Saved, write: OutgoingWrite): Before {
  const id = targetOf(write);
  switch (actionOf(write)) {
    case "update_place":
      return { place: saved.places?.find((place) => place.id === id) };
    case "delete_place":
      return {
        place: saved.places?.find((place) => place.id === id),
        unlinked: saved.missions?.flatMap((mission) =>
          mission.place === id ? [mission.id] : [],
        ),
      };
    case "update_mission":
    case "delete_mission":
    case "set_days":
    case "tick_mission":
      return { mission: saved.missions?.find((mission) => mission.id === id) };
    case "update_chapter":
    case "tick_chapter":
      return { chapter: saved.chapters?.find((chapter) => chapter.id === id) };
    case "delete_chapter":
      return {
        chapter: saved.chapters?.find((chapter) => chapter.id === id),
        unlinked: saved.missions?.flatMap((mission) =>
          mission.chapter === id ? [mission.id] : [],
        ),
      };
    case "move_chapter": {
      const { missions } = write.body as ChapterMove;
      return {
        chapter: saved.chapters?.find((chapter) => chapter.id === id),
        moved: saved.missions?.filter((row) => missions.includes(row.id)),
      };
    }
    default:
      return {};
  }
}

/** True when a write changes something that is not in the saved lists. */
export function isMissing(saved: Saved, write: OutgoingWrite): boolean {
  const action = actionOf(write);
  if (action.startsWith("create_") || action === "undo") return false;
  const kind = action === "record" ? "missions" : listOf(action);
  const rows: { id: string }[] | undefined = saved[kind];
  return !rows?.some(({ id }) => id === targetOf(write));
}

/**
 * The lists after one write, and its answer. `answer` is what the server said,
 * and is left out when it has not said anything yet.
 */
export function applyChange(
  saved: Saved,
  change: Change,
  answer?: unknown,
): { saved: Saved; answer: unknown } {
  const { write } = change;
  const action = actionOf(write);
  const id = targetOf(write);
  const now = occurredAt(write);
  const stamps = { created_date: now, modified_date: now };

  const place = (row: PlaceRead) => ({
    saved: told(
      { ...saved, places: put(saved.places, row) },
      eventOf(write, { place: id }),
    ),
    answer: row,
  });
  const mission = (row: MissionRead) => ({
    saved: told(
      { ...saved, missions: put(saved.missions, row) },
      eventOf(write, { mission: id }),
    ),
    answer: row,
  });
  const chapter = (row: ChapterRead) => ({
    saved: told(
      { ...saved, chapters: put(saved.chapters, row) },
      eventOf(write, { chapter: id }),
    ),
    answer: row,
  });
  /** What was changed is not on this device, so only the event is known. */
  const unknown = (fields: Partial<EventRead>) => ({
    saved: told(saved, eventOf(write, fields)),
    answer: answer ?? { ...sent(write.body ?? {}), id },
  });

  switch (action) {
    case "create_place":
      return place(
        (answer as PlaceRead | undefined) ??
          ({ ...NEW_PLACE, ...sent(write.body), ...stamps } as PlaceRead),
      );
    case "update_place": {
      if (answer) return place(answer as PlaceRead);
      const old = saved.places?.find((row) => row.id === id);
      if (!old) return unknown({ place: id });
      const fields = sent<PlaceUpdate>(write.body);
      return place({ ...old, ...fields, modified_date: now });
    }
    case "delete_place":
      return {
        saved: told(
          {
            ...saved,
            places: without(saved.places, id),
            missions: saved.missions?.map((row) =>
              row.place === id ? { ...row, place: null } : row,
            ),
          },
          eventOf(write, { place: id }),
        ),
        answer: null,
      };
    case "create_mission": {
      if (answer) return mission(answer as MissionRead);
      const fields = sent<MissionCreate>(write.body);
      const after = fields.after?.toSorted() ?? [];
      return mission({
        ...NEW_MISSION,
        ...fields,
        after,
        checklist: withTicks(fields.checklist ?? []),
        ...stamps,
      } as MissionRead);
    }
    case "update_mission": {
      if (answer) return mission(answer as MissionRead);
      const old = saved.missions?.find((row) => row.id === id);
      if (!old) return unknown({ mission: id });
      const fields = sent<MissionUpdate>(write.body);
      return mission({
        ...old,
        ...fields,
        after: fields.after?.toSorted() ?? old.after,
        // A mission that happens once has no times for single days.
        overrides: fields.recurrence?.type === "once" ? [] : old.overrides,
        checklist: fields.checklist
          ? withTicks(fields.checklist, old.checklist)
          : old.checklist,
        modified_date: now,
      });
    }
    case "set_days": {
      if (answer) return mission(answer as MissionRead);
      const old = saved.missions?.find((row) => row.id === id);
      if (!old) return unknown({ mission: id });
      const { days } = write.body as MissionSetDays;
      return mission({
        ...old,
        overrides: withDays(old, days),
        modified_date: now,
      });
    }
    case "tick_mission": {
      if (answer) return mission(answer as MissionRead);
      const old = saved.missions?.find((row) => row.id === id);
      if (!old) return unknown({ mission: id });
      return mission({
        ...old,
        checklist: ticked(old.checklist, write.body),
        modified_date: now,
      });
    }
    case "create_chapter": {
      const fields = sent<ChapterCreate>(write.body);
      return chapter(
        (answer as ChapterRead | undefined) ??
          ({
            ...NEW_CHAPTER,
            ...fields,
            checklist: withTicks(fields.checklist ?? []),
            ...stamps,
          } as ChapterRead),
      );
    }
    case "update_chapter":
    case "tick_chapter": {
      if (answer) return chapter(answer as ChapterRead);
      const old = saved.chapters?.find((row) => row.id === id);
      if (!old) return unknown({ chapter: id });
      if (action === "tick_chapter")
        return chapter({
          ...old,
          checklist: ticked(old.checklist, write.body),
          modified_date: now,
        });
      const fields = sent<ChapterUpdate>(write.body);
      return chapter({
        ...old,
        ...fields,
        checklist: fields.checklist
          ? withTicks(fields.checklist, old.checklist)
          : old.checklist,
        modified_date: now,
      });
    }
    case "move_chapter": {
      const body = write.body as ChapterMove;
      const old = saved.chapters?.find((row) => row.id === id);
      if (!answer && !old) return unknown({ chapter: id });
      // From the days before the move: the lists may have it already, when only the
      // answer was lost.
      const from = change.before.chapter ?? old!;
      const was = new Map(change.before.moved?.map((row) => [row.id, row]));
      const moved = (answer as ChapterMoved | undefined) ?? {
        chapter: {
          ...old!,
          starts_on: moveDate(from.starts_on, body.days),
          ends_on: moveDate(from.ends_on, body.days),
          modified_date: now,
        },
        missions: (saved.missions ?? [])
          .filter((row) => body.missions.includes(row.id))
          .map((row) => {
            const { starts_on, ends_on, due_on, overrides } = moveMission(
              was.get(row.id) ?? row,
              body.days,
            );
            const days = { starts_on, ends_on, due_on, overrides };
            return { ...row, ...days, modified_date: now };
          }),
      };
      return {
        saved: told(
          {
            ...saved,
            chapters: put(saved.chapters, moved.chapter),
            missions: moved.missions.reduce(put, saved.missions),
          },
          eventOf(write, { chapter: id }),
        ),
        answer: moved,
      };
    }
    case "delete_chapter":
      return {
        saved: told(
          {
            ...saved,
            chapters: without(saved.chapters, id),
            missions: saved.missions?.map((row) =>
              row.chapter === id ? { ...row, chapter: null } : row,
            ),
          },
          eventOf(write, { chapter: id }),
        ),
        answer: null,
      };
    case "delete_mission":
      return {
        saved: told(
          { ...saved, missions: without(saved.missions, id) },
          eventOf(write, { mission: id }),
        ),
        answer: null,
      };
    case "record": {
      const { occurrence_date } = write.body as RecordEvent;
      const event =
        (answer as EventRead | undefined) ??
        eventOf(write, { mission: id, occurrence_date });
      return { saved: told(saved, event, answer !== undefined), answer: event };
    }
    case "undo":
      return undone(saved, change, answer as UndoResponse | undefined);
  }
}

/* Undoing --------------------------------------------------------------- */

/** The old values of the fields that an update has sent. */
function oldFields<Row extends object>(old: Row, body: unknown) {
  return Object.fromEntries(
    Object.keys(sent<Row>(body)).map((name) => [name, old[name as keyof Row]]),
  ) as Partial<Row>;
}

/** `current` without what one write did, as `checklist_before` on the server. */
function listBefore(
  old: readonly ChecklistItem[] = [],
  current: readonly ChecklistItem[] = [],
  body: unknown,
): ChecklistItem[] {
  const now = new Map(current.map((item) => [item.id, item]));
  if ("items" in (body as object)) {
    const { items, ticked_for } = body as TickRequest;
    const before = new Map(old.map((item) => [item.id, item]));
    return current.map((item) => {
      const was = before.get(item.id);
      const changed = items.includes(item.id) && was?.ticked_for !== ticked_for;
      return was && changed ? { ...item, ticked_for: was.ticked_for } : item;
    });
  }
  const { checklist } = body as { checklist?: ChecklistItemWrite[] };
  if (!checklist) return [...current];
  const sentIds = new Set(checklist.map(({ id }) => id));
  const oldIds = new Set(old.map(({ id }) => id));
  return [
    // One that was taken off since stays away. One that this took off comes back.
    ...old
      .filter(({ id }) => now.has(id) || !sentIds.has(id))
      .map((item) => ({
        ...item,
        ticked_for: (now.get(item.id) ?? item).ticked_for,
      })),
    ...current.filter(({ id }) => !oldIds.has(id) && !sentIds.has(id)),
  ];
}

/** Takes one change back. Without its `before`, only a new row can go. */
function reverted(saved: Saved, { write, before }: Change): Saved {
  const id = targetOf(write);
  const place = saved.places?.find((row) => row.id === id);
  const mission = saved.missions?.find((row) => row.id === id);
  const chapter = saved.chapters?.find((row) => row.id === id);
  switch (actionOf(write)) {
    case "create_chapter":
      return {
        ...saved,
        chapters: without(saved.chapters, id),
        missions: saved.missions?.map((row) =>
          row.chapter === id ? { ...row, chapter: null } : row,
        ),
      };
    case "delete_chapter":
      if (!before.chapter) return saved;
      return {
        ...saved,
        chapters: put(saved.chapters, chapter ?? before.chapter),
        // A mission that is in another chapter by now stays there.
        missions: saved.missions?.map((row) =>
          row.chapter === null && before.unlinked?.includes(row.id)
            ? { ...row, chapter: id }
            : row,
        ),
      };
    case "update_chapter":
    case "tick_chapter": {
      if (!before.chapter || !chapter) return saved;
      const fields =
        actionOf(write) === "tick_chapter"
          ? {}
          : oldFields(before.chapter, write.body);
      return {
        ...saved,
        chapters: put(saved.chapters, {
          ...chapter,
          ...fields,
          checklist: listBefore(
            before.chapter.checklist,
            chapter.checklist,
            write.body,
          ),
        }),
      };
    }
    case "move_chapter": {
      if (!before.chapter || !chapter) return saved;
      const { starts_on, ends_on } = before.chapter;
      const old = new Map(before.moved?.map((row) => [row.id, row]));
      const { days } = write.body as ChapterMove;
      return {
        ...saved,
        chapters: put(saved.chapters, { ...chapter, starts_on, ends_on }),
        missions: saved.missions?.map((row) => {
          const was = old.get(row.id);
          // One that has left the chapter since keeps its days.
          if (!was || row.chapter !== id) return row;
          const moved = new Set(
            was.overrides.map(({ date }) => addDays(date, days)),
          );
          const kept = row.overrides.filter(({ date }) => !moved.has(date));
          return {
            ...row,
            starts_on: was.starts_on,
            ends_on: was.ends_on,
            due_on: was.due_on,
            overrides: withDays({ ...row, overrides: kept }, was.overrides),
          };
        }),
      };
    }
    case "tick_mission":
      if (!before.mission || !mission) return saved;
      return {
        ...saved,
        missions: put(saved.missions, {
          ...mission,
          checklist: listBefore(
            before.mission.checklist,
            mission.checklist,
            write.body,
          ),
        }),
      };
    case "create_place":
      return {
        ...saved,
        places: without(saved.places, id),
        missions: saved.missions?.map((row) =>
          row.place === id ? { ...row, place: null } : row,
        ),
      };
    case "create_mission":
      return { ...saved, missions: without(saved.missions, id) };
    case "delete_place":
      if (!before.place) return saved;
      return {
        ...saved,
        places: put(saved.places, place ?? before.place),
        // A mission that got another place in the meantime keeps it.
        missions: saved.missions?.map((row) =>
          row.place === null && before.unlinked?.includes(row.id)
            ? { ...row, place: id }
            : row,
        ),
      };
    case "delete_mission":
      if (!before.mission) return saved;
      return {
        ...saved,
        missions: put(saved.missions, mission ?? before.mission),
      };
    case "update_place":
      if (!before.place || !place) return saved;
      return {
        ...saved,
        places: put(saved.places, {
          ...place,
          ...oldFields(before.place, write.body),
        }),
      };
    case "update_mission": {
      if (!before.mission || !mission) return saved;
      const row = {
        ...mission,
        ...oldFields(before.mission, write.body),
        checklist: listBefore(
          before.mission.checklist,
          mission.checklist,
          write.body,
        ),
      };
      const { recurrence } = write.body as MissionUpdate;
      if (row.recurrence.type === "once") row.overrides = [];
      else if (recurrence?.type === "once")
        row.overrides = before.mission.overrides;
      return { ...saved, missions: put(saved.missions, row) };
    }
    case "set_days": {
      if (!before.mission || !mission) return saved;
      const { days } = write.body as MissionSetDays;
      const dates = new Set(days.map(({ date }) => date));
      const old = before.mission.overrides.filter(({ date }) =>
        dates.has(date),
      );
      const kept = mission.overrides.filter(({ date }) => !dates.has(date));
      const overrides = withDays({ ...mission, overrides: kept }, old);
      return {
        ...saved,
        missions: put(saved.missions, { ...mission, overrides }),
      };
    }
    default:
      // The `undone` event alone takes back what was recorded.
      return saved;
  }
}

function undone(
  saved: Saved,
  { write, undoes = [] }: Change,
  answer: UndoResponse | undefined,
): { saved: Saved; answer: UndoResponse } {
  const rows = undoes.reduce(reverted, saved);
  if (answer)
    return {
      saved: answer.events.reduce((all, event) => told(all, event, true), rows),
      answer,
    };
  const events = undoes.map((change, index) => {
    const { command_id } = change.write;
    const old = saved.events?.find((event) => event.command_id === command_id);
    // Each event has a command ID of its own, as on the server.
    const own = index === 0 ? write.command_id : `${write.command_id}:${index}`;
    return eventOf(write, {
      id: own,
      command_id: own,
      mission: old?.mission ?? null,
      place: old?.place ?? null,
      chapter: old?.chapter ?? null,
      occurrence_date: old?.occurrence_date ?? null,
      reverts: old?.id ?? command_id,
    });
  });
  return {
    saved: events.reduce((all, event) => told(all, event), rows),
    answer: { events },
  };
}
