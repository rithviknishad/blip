/**
 * The memory of the mock server. It follows docs/contracts/README.md, not the
 * frontend's own schemas, so a request that the real API would refuse fails
 * here too. Seeded from docs/contracts/sample-world.json.
 */
import type { Alert, AlertSettings } from "@/alerts/types";
import type { AreaRead } from "@/types/area/area";
import type { EventRead, EventSource, EventVerb } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import type { TokenRead } from "@/types/token/token";
import type { UserRead } from "@/types/user/user";
import sampleWorld from "@contracts/sample-world.json";

/** What a row was before an event. Null means that it did not exist. */
interface Before {
  place?: PlaceRead | null;
  mission?: MissionRead | null;
  /** Missions that lost their place when it was deleted. */
  unlinked?: string[];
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

export function seed(): MockState {
  const stamps = { created_date: SEEDED_AT, modified_date: SEEDED_AT };
  const placeIds = new Map<string | null, string>(
    sampleWorld.places.map(({ key, id }) => [key, id]),
  );
  const missionIds = new Map(
    sampleWorld.missions.map(({ key, id }) => [key, id]),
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
    missions: sampleWorld.missions.map(
      ({ key: _key, ...mission }) =>
        ({
          ...mission,
          place: placeIds.get(mission.place) ?? null,
          after: mission.after.map((key: string) => missionIds.get(key)),
          ...stamps,
        }) as MissionRead,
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

export class MockDb {
  state = seed();

  reset(state: MockState = seed()) {
    this.state = state;
  }

  put(kind: "places" | "missions", row: PlaceRead | MissionRead) {
    const rows: (PlaceRead | MissionRead)[] = this.state[kind];
    const index = rows.findIndex(({ id }) => id === row.id);
    if (index < 0) rows.push(row);
    else rows[index] = row;
  }

  remove(kind: "places" | "missions", id: string) {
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

  /** The kind of a mission, which may be deleted. Then its delete still knows it. */
  kindOf(missionId: string | null) {
    const { missions, events } = this.state;
    const deleted = events.map(({ before }) => before.mission);
    return (
      [...missions, ...deleted].find((mission) => mission?.id === missionId)
        ?.kind ?? null
    );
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
    for (const mission of this.state.missions)
      if (before.unlinked?.includes(mission.id)) mission.place = event.place;
  }
}
