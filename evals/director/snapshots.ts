/**
 * Builds the snapshot of every eval case with the app's own `joinWorld` and
 * `buildSnapshot`, so the evaluation sees exactly what the app sends. Only the
 * invented sample world is used (docs/contracts/sample-world.json).
 *
 * Run from frontend/: `npx tsx ../evals/director/snapshots.ts`.
 * Writes evals/director/.build/snapshots.json (git-ignored):
 * { "requests": { <case id>: snapshot }, "snapshots": {...}, "suggest": {...} }
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSnapshot } from "@/ai/snapshot";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import { joinWorld } from "@/world/joinWorld";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const read = (path: string) => JSON.parse(readFileSync(join(HERE, path), "utf8"));

// The sample world uses one fixed zone, so its offset is fixed too.
const OFFSET = "+05:30";
const NAMESPACE = "30000000-0000-4000-8000-";

interface SampleMission {
  key: string;
  id: string;
  place: string | null;
  after: string[];
  [field: string]: unknown;
}
interface SamplePlace {
  key: string;
  id: string;
  [field: string]: unknown;
}
interface Case {
  id: string;
  now: string;
  events?: { mission: string; verb: string; date: string; time: string }[];
  extra_missions?: SampleMission[];
  extra_places?: SamplePlace[];
  /** Whether the chapter of sample-chapter.json and its missions are there. */
  chapter?: boolean;
}

const sample = JSON.parse(
  readFileSync(join(ROOT, "docs/contracts/sample-world.json"), "utf8"),
);
const festival = JSON.parse(
  readFileSync(join(ROOT, "docs/contracts/sample-chapter.json"), "utf8"),
);
const TIMEZONE: string = sample.timezone;
const POSITION = sample.position;
const STAMP = "2026-12-26T00:00:00Z";

function placeRead(raw: SamplePlace, id: string): PlaceRead {
  const { key: _key, ...rest } = raw;
  return {
    ...rest,
    id,
    notes: rest.notes ?? "",
    created_date: STAMP,
    modified_date: STAMP,
  } as unknown as PlaceRead;
}

/** A mission in the sample world's format, with keys turned into IDs. */
function missionRead(
  raw: SampleMission,
  ids: { places: Map<string, string>; missions: Map<string, string> },
): MissionRead {
  const { key: _key, ...rest } = raw;
  const placeId = rest.place ? ids.places.get(rest.place as string) : null;
  if (rest.place && !placeId) throw new Error(`unknown place ${rest.place}`);
  return {
    ...rest,
    id: raw.id,
    place: placeId ?? null,
    after: raw.after.map((key) => {
      const id = ids.missions.get(key);
      if (!id) throw new Error(`unknown mission ${key}`);
      return id;
    }),
    notes: (rest.notes as string) ?? "",
    created_date: STAMP,
    modified_date: STAMP,
  } as unknown as MissionRead;
}

function chapterRead(): ChapterRead {
  const { key: _key, ...rest } = festival.chapter;
  return { ...rest, created_date: STAMP, modified_date: STAMP } as ChapterRead;
}

function buildOne(c: Case) {
  const places: PlaceRead[] = [
    ...sample.places.map((p: SamplePlace) => placeRead(p, p.id)),
    ...(c.extra_places ?? []).map((p) => placeRead(p, p.id)),
  ];
  const missionsRaw: SampleMission[] = [
    ...sample.missions,
    ...(c.chapter
      ? festival.missions.map((m: SampleMission) => ({
          ...m,
          chapter: festival.chapter.id,
        }))
      : []),
    ...(c.extra_missions ?? []),
  ];
  // Two tables: a place and a mission may have the same key, as "gallery" does.
  const ids = {
    places: new Map<string, string>(),
    missions: new Map<string, string>(),
  };
  for (const p of [...sample.places, ...(c.extra_places ?? [])])
    ids.places.set(p.key, p.id);
  for (const m of missionsRaw) ids.missions.set(m.key, m.id);

  const missions = missionsRaw.map((m) => missionRead(m, ids));
  const events: EventRead[] = (c.events ?? []).map((e, i) => {
    const mission = missions.find((m) => m.id === ids.missions.get(e.mission));
    if (!mission) throw new Error(`event on unknown mission ${e.mission}`);
    const n = String(i + 1).padStart(12, "0");
    return {
      id: `${NAMESPACE}${n}`,
      verb: e.verb,
      mission: mission.id,
      place: mission.place,
      occurrence_date: e.date,
      occurred_at: `${e.date}T${e.time}:00${OFFSET}`,
      source: "form",
      command_id: `${NAMESPACE}${String(i + 1000).padStart(12, "0")}`,
      batch_id: null,
      reverts: null,
      created_date: STAMP,
    } as unknown as EventRead;
  });

  const joined = joinWorld({
    missions,
    places,
    chapters: c.chapter ? [chapterRead()] : [],
    events,
    now: new Date(`${c.now}:00${OFFSET}`),
    timezone: TIMEZONE,
    position: POSITION,
  });
  for (const mission of joined.missions)
    if (mission.place && !mission.place_read)
      throw new Error(`${c.id}: ${mission.title} lost its place`);
  return buildSnapshot(joined as Parameters<typeof buildSnapshot>[0]);
}

const requests: Case[] = read("cases/requests.json");
const snapshots: Case[] = read("cases/snapshots.json");

const suggest: Record<"asks" | "offers", Case[]> = read("cases/suggest.json");

const out = {
  requests: {} as Record<string, unknown>,
  snapshots: {} as Record<string, unknown>,
  suggest: {} as Record<string, unknown>,
};
for (const c of requests) out.requests[c.id] = buildOne(c);
for (const c of snapshots) out.snapshots[c.id] = buildOne(c);
for (const c of [...suggest.asks, ...suggest.offers]) out.suggest[c.id] = buildOne(c);

mkdirSync(join(HERE, ".build"), { recursive: true });
writeFileSync(join(HERE, ".build/snapshots.json"), JSON.stringify(out, null, 2) + "\n");
console.log(
  `snapshots: ${requests.length} request cases, ${snapshots.length} snapshot cases, ${suggest.asks.length + suggest.offers.length} about side missions -> evals/director/.build/snapshots.json`,
);
