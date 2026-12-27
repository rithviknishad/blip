/**
 * The memory of the mock server. It follows docs/contracts/README.md, not the
 * frontend's own schemas, so a request that the real API would refuse fails
 * here too. Seeded from docs/contracts/sample-world.json.
 */
import type { Alert, AlertSettings } from "@/alerts/types";
import type { AreaRead } from "@/types/area/area";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { ChecklistItem, ChecklistItemWrite } from "@/types/checklist";
import type { EventRead, EventSource, EventVerb } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import type { TokenRead } from "@/types/token/token";
import type { UserRead } from "@/types/user/user";
import sampleChapter from "@contracts/sample-chapter.json";
import sampleWorld from "@contracts/sample-world.json";

/** What a row was before an event. Null means that it did not exist. */
interface Before {
  place?: PlaceRead | null;
  mission?: MissionRead | null;
  chapter?: ChapterRead | null;
  /** Missions that lost their place or chapter when it was deleted. */
  unlinked?: string[];
  /** Missions that moved with their chapter. */
  moved?: MissionRead[];
}

interface StoredEvent {
  event: EventRead;
  before: Before;
  /** The first answer, given again when the command ID is repeated. */
  response: { status: number; body: unknown };
}

export interface MockState {
  user: UserRead;
  /** All lists are oldest first. */
  places: PlaceRead[];
  missions: MissionRead[];
  chapters: ChapterRead[];
  events: StoredEvent[];
  areas: AreaRead[];
  tokens: TokenRead[];
  /** `devices` is counted from the subscriptions. */
  alertSettings: AlertSettings;
  /** What was sent last. */
  alertPlan: Alert[];
  subscriptions: { id: string; endpoint: string }[];
  /** The missions of the tests that were asked for. */
  alertTests: (string | null)[];
}

export interface CommandInfo {
  command_id: string;
  batch_id: string | null;
  source: EventSource;
  occurred_at: string;
}

const SEEDED_AT = "2026-12-25T04:30:00Z";

/** `withChapter` adds the chapter of sample-chapter.json and its missions. */
export function seed(withChapter = false): MockState {
  const stamps = { created_date: SEEDED_AT, modified_date: SEEDED_AT };
  const placeIds = new Map<string | null, string>(
    sampleWorld.places.map(({ key, id }) => [key, id]),
  );
  const missionIds = new Map(
    [...sampleWorld.missions, ...sampleChapter.missions].map(({ key, id }) => [
      key,
      id,
    ]),
  );
  return structuredClone({
    user: {
      id: "90000000-0000-4000-8000-000000000001",
      username: "player",
      timezone: sampleWorld.timezone,
    },
    places: sampleWorld.places.map(
      ({ key: _key, ...place }) => ({ ...place, ...stamps }) as PlaceRead,
    ),
    missions: [
      ...sampleWorld.missions.map((mission) => ({
        ...mission,
        chapter: null,
        optional: false,
        checklist: [],
      })),
      ...(withChapter ? sampleChapter.missions : []).map((mission) => ({
        ...mission,
        chapter: sampleChapter.chapter.id,
      })),
    ].map(
      ({ key: _key, ...mission }) =>
        ({
          ...mission,
          place: placeIds.get(mission.place) ?? null,
          after: mission.after.map((key: string) => missionIds.get(key)),
          ...stamps,
        }) as MissionRead,
    ),
    chapters: (withChapter ? [sampleChapter.chapter] : []).map(
      ({ key: _key, ...chapter }) => ({ ...chapter, ...stamps }) as ChapterRead,
    ),
    events: [],
    // The sample world is unlocked, and nothing else.
    areas: [
      {
        id: "40000000-0000-4000-8000-000000000001",
        cell: "10/728/483",
        name: "Harbour city",
        state: "ready",
        error: null,
        bytes: 14_680_064,
        file: "areas/10-728-483-20261224.pmtiles",
        is_home: true,
        ...stamps,
      },
    ],
    tokens: [],
    alertSettings: {
      minutes_before: 15 as const,
      quiet_from: "22:00",
      quiet_to: "07:00",
      devices: 0,
      // From the example of RFC 8291: a browser takes only a real key.
      public_key:
        "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    },
    alertPlan: [],
    subscriptions: [],
    alertTests: [],
  });
}

type RowKind = "places" | "missions" | "chapters";

/** A list as it was sent, with the ticks of the items that were there. */
export function withTicks(
  sent: readonly ChecklistItemWrite[],
  old: readonly ChecklistItem[] = [],
): ChecklistItem[] {
  return sent.map((item) => ({
    ...item,
    ticked_for: old.find(({ id }) => id === item.id)?.ticked_for ?? null,
  }));
}

export class MockDb {
  state = seed();

  reset(state: MockState = seed()) {
    this.state = state;
  }

  put(kind: RowKind, row: PlaceRead | MissionRead | ChapterRead) {
    const rows: { id: string }[] = this.state[kind];
    const index = rows.findIndex(({ id }) => id === row.id);
    if (index < 0) rows.push(row);
    else rows[index] = row;
  }

  remove(kind: RowKind, id: string) {
    const rows: { id: string }[] = this.state[kind];
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) rows.splice(index, 1);
  }

  /** Takes the place off its missions and returns their IDs. */
  unlinkPlace(placeId: string) {
    const missions = this.state.missions.filter((m) => m.place === placeId);
    for (const mission of missions) mission.place = null;
    return missions.map(({ id }) => id);
  }

  /** The same for a chapter. */
  unlinkChapter(chapterId: string) {
    const missions = this.state.missions.filter((m) => m.chapter === chapterId);
    for (const mission of missions) mission.chapter = null;
    return missions.map(({ id }) => id);
  }

  addEvent(
    info: CommandInfo,
    verb: EventVerb,
    fields: Partial<EventRead>,
    before: Before = {},
  ) {
    const event: EventRead = {
      id: crypto.randomUUID(),
      verb,
      mission: null,
      place: null,
      chapter: null,
      occurrence_date: null,
      reverts: null,
      ...fields,
      ...info,
      created_date: new Date().toISOString(),
    };
    const stored: StoredEvent = {
      event,
      before,
      response: { status: 200, body: null },
    };
    this.state.events.push(stored);
    return stored;
  }

  isUndone(eventId: string) {
    return this.state.events.some(({ event }) => event.reverts === eventId);
  }

  /** What counts of a mission, which may be deleted. Then its delete still knows it. */
  countsOf(missionId: string | null) {
    const { missions, events } = this.state;
    const deleted = events.map(({ before }) => before.mission);
    const mission = [...missions, ...deleted].find(
      (row) => row?.id === missionId,
    );
    return {
      kind: mission?.kind ?? null,
      optional: Boolean(mission?.optional && mission.chapter),
    };
  }

  /** Puts back what one event changed. */
  revert({ event, before }: StoredEvent) {
    if (before.place === null && event.place) {
      this.unlinkPlace(event.place);
      this.remove("places", event.place);
    } else if (before.place) {
      this.put("places", before.place);
    }
    if (before.mission === null && event.mission)
      this.remove("missions", event.mission);
    else if (before.mission) this.put("missions", before.mission);
    if (before.chapter === null && event.chapter) {
      this.unlinkChapter(event.chapter);
      this.remove("chapters", event.chapter);
    } else if (before.chapter) this.put("chapters", before.chapter);
    const inside = this.state.missions.filter(
      ({ chapter }) => chapter === event.chapter,
    );
    // One that has left the chapter since keeps its days.
    for (const mission of before.moved ?? [])
      if (inside.some(({ id }) => id === mission.id))
        this.put("missions", mission);
    for (const mission of this.state.missions)
      if (before.unlinked?.includes(mission.id)) {
        if (event.place) mission.place = event.place;
        else mission.chapter = event.chapter;
      }
  }
}
