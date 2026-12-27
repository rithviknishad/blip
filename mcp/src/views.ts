/**
 * What agents see. Every field is named here, so nothing else can leak: no coordinates,
 * no address of a saved place, no notes and no arrivals (ADR 0013, ADR 0027).
 */
import { plain, text } from "./words.ts";
import type { Day } from "./world.ts";
import { nextDays, snapshotMission } from "@/ai/snapshot";
import { statusLine } from "@/components/MissionCard/statusLine";
import { shownItems } from "@/engine";
import { isOpenAt } from "@/engine/occurrence";
import { localDateTime } from "@/engine/time";
import type { EventRead } from "@/types/event/event";
import type { PlaceRead } from "@/types/place/place";
import type { World, WorldChapter, WorldMission } from "@/world/types";

/** Without what is null or empty: an agent pays for every word. */
function compact<Shape extends object>(shape: Shape): Partial<Shape> {
  return Object.fromEntries(
    Object.entries(shape).filter(
      ([, value]) =>
        value !== null &&
        value !== undefined &&
        !(Array.isArray(value) && value.length === 0),
    ),
  ) as Partial<Shape>;
}

const named = (mission: WorldMission) => ({
  id: mission.id,
  title: plain(mission.title),
});

/** The missions with these ids, in the same order. */
const missionsOf = (ids: readonly string[], world: World) =>
  ids.flatMap(
    (id) => world.missions.find((mission) => mission.id === id) ?? [],
  );

/** Why the mission has its status, in the words of its card in the app. */
export function reasonOf(mission: WorldMission, world: World) {
  const { key, values } = statusLine(mission, world);
  return plain(text(`mission:${key}`, values));
}

/** A mission in a list. */
export function missionView(mission: WorldMission, world: World) {
  const seen = snapshotMission(mission, [], dayOf(world));
  const chapter = world.chapters.find(({ id }) => id === mission.chapter);
  const { id, kind, status, waiting_for, repeats, estimate_minutes } = seen;
  const { starts_at, ends_at, unlocks_at } = seen;
  const place = mission.place_read;
  return compact({
    ...named(mission),
    id,
    kind,
    status,
    why: reasonOf(mission, world),
    waiting_for: missionsOf(waiting_for, world).map(named),
    starts_at,
    ends_at,
    unlocks_at,
    repeats: repeats === "once" ? null : repeats,
    place: place && { id: place.id, name: plain(place.name) },
    estimate_minutes,
    chapter: chapter && { id: chapter.id, title: plain(chapter.title) },
    optional: (chapter && mission.optional) || null,
    checklist: listView(mission, world),
  });
}

const dayOf = (world: World) => world.local_now.slice(0, 10);

/** What to bring, and what is ticked. For a repeating mission, those of this turn. */
const listView = (owner: WorldMission | WorldChapter, world: World) =>
  shownItems(
    owner,
    "derived" in owner && "recurrence" in owner ? owner.derived : null,
    dayOf(world),
  ).map(({ text, ticked }) => ({ text: plain(text), ticked }));

/** A chapter in a list. */
export function chapterView(chapter: WorldChapter, world: World) {
  const { status, in_focus, must, optional } = chapter.derived;
  return compact({
    id: chapter.id,
    title: plain(chapter.title),
    status,
    in_focus,
    starts_on: chapter.starts_on,
    ends_on: chapter.ends_on,
    must_be_done: `${must.settled} of ${must.total}`,
    optional: optional.total
      ? `${optional.settled} of ${optional.total}`
      : null,
    checklist: listView(chapter, world),
  });
}

/** A chapter with all its missions, by when they are. */
export function chapterDetail(chapter: WorldChapter, world: World) {
  const at = ({ derived, starts_on }: WorldMission) =>
    derived.starts_at ?? derived.unlocks_at ?? starts_on;
  return {
    ...chapterView(chapter, world),
    missions: world.missions
      .filter((mission) => mission.chapter === chapter.id)
      .toSorted(
        (a, b) => at(a).localeCompare(at(b)) || a.title.localeCompare(b.title),
      )
      .map((mission) => {
        const { chapter: _own, ...view } = missionView(mission, world);
        return { ...view, starts_on: mission.starts_on };
      }),
  };
}

/**
 * Every date from today on that has times of its own or is cancelled. `next_days` ends
 * after a week, and a roster is often known for longer.
 */
const singleDates = (mission: WorldMission, today: string) =>
  mission.overrides
    .filter(({ date }) => date >= today)
    .map(({ date, window_start, window_end, cancelled }) =>
      cancelled
        ? { date, cancelled }
        : { date, start: window_start, end: window_end },
    );

/** One mission, with everything that `update_mission` and `set_days` can change. */
export function missionDetail(mission: WorldMission, world: World) {
  const link = (other: WorldMission) => ({
    ...named(other),
    status: other.derived.status,
  });
  const today = dayOf(world);
  return {
    ...missionView(mission, world),
    ...compact({
      starts_on: mission.starts_on,
      ends_on: mission.ends_on,
      due_on: mission.due_on,
      window_start: mission.window_start,
      window_end: mission.window_end,
      recurrence: mission.recurrence,
      next_days: nextDays(mission, today),
      single_dates: singleDates(mission, today),
      after: missionsOf(mission.after, world).map(link),
      unlocks: world.missions
        .filter(({ after }) => after.includes(mission.id))
        .map(link),
      // The API gives null for a note that is there, and "" when there is none.
      has_notes: mission.notes !== "" || null,
    }),
  };
}

export function placeView(place: PlaceRead, world: World) {
  return compact({
    id: place.id,
    name: plain(place.name),
    aliases: place.aliases.map(plain),
    category: place.category,
    opening_rules: place.opening_rules,
    open_now: isOpenAt(place, world.local_now),
    missions: world.missions.filter(({ place: id }) => id === place.id).length,
    has_notes: place.notes !== "" || null,
  });
}

/** What happened, on the person's clock. */
export function eventView(event: EventRead, day: Day) {
  const mission = day.missions.find(({ id }) => id === event.mission);
  const place = day.places.find(({ id }) => id === event.place);
  const chapter = day.chapters.find(({ id }) => id === event.chapter);
  const about = event.mission
    ? {
        mission: mission
          ? named(mission)
          : { id: event.mission, title: "(deleted)" },
      }
    : event.place
      ? {
          place: place
            ? { id: place.id, name: plain(place.name) }
            : { id: event.place, name: "(deleted)" },
        }
      : event.chapter
        ? {
            chapter: {
              id: event.chapter,
              title: chapter ? plain(chapter.title) : "(deleted)",
            },
          }
        : {};
  return {
    event_id: event.id,
    at: localDateTime(event.occurred_at, day.timezone),
    what: event.verb,
    ...about,
    ...compact({
      for_date: event.occurrence_date,
      by: event.source,
      batch_id: event.batch_id,
      undone: day.events.some(({ reverts }) => reverts === event.id) || null,
      undid: event.reverts,
    }),
  };
}

/** Why `plainNext` chose this mission. */
export function whyNext(
  { kind, derived, chapter }: WorldMission,
  world: World,
): string {
  switch (derived.status) {
    case "active":
      return "It is started and not finished.";
    case "overdue":
      return "It is overdue, and that comes before anything new.";
    case "available":
      return kind === "main"
        ? "It can be done now, and a main mission comes first."
        : chapter !== null && chapter === world.focus?.id
          ? "It can be done now, and belongs to the chapter in focus."
          : "It can be done now, and no main mission is due.";
    default:
      return world.missions.some(
        (other) => other.derived.status === "available",
      )
        ? "It is a main mission and starts within 2 hours."
        : "Nothing can be done right now, and this comes up next.";
  }
}
