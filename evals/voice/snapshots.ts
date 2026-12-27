/**
 * Builds the snapshot of every phrase with the app's own `joinWorld` and `buildSnapshot`,
 * from the invented sample world and the phrase's `now` and `events`.
 *
 * Run from frontend/: `npx tsx ../evals/voice/snapshots.ts`.
 * Writes evals/voice/.build/snapshots.json (git-ignored): { <phrase id>: snapshot }
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSnapshot } from "@/ai/snapshot";
import { seed } from "@/mocks/db";
import type { EventRead } from "@/types/event/event";
import { joinWorld } from "@/world/joinWorld";
import sample from "@contracts/sample-world.json";

const HERE = dirname(fileURLToPath(import.meta.url));
// The sample world uses one fixed zone, so its offset is fixed too.
const OFFSET = "+05:30";
const idOf = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface Phrase {
  id: string;
  now: string;
  events: { mission: string; verb: string; date: string; time: string }[];
  /** Whether the chapter of sample-chapter.json is there. */
  chapter?: boolean;
}

function snapshotOf(phrase: Phrase) {
  const { missions, places, chapters } = seed(phrase.chapter);
  const events = phrase.events.map((event, i) => {
    const id = sample.missions.find(({ key }) => key === event.mission)?.id;
    const mission = missions.find((m) => m.id === id);
    if (!mission) throw new Error(`${phrase.id}: no mission ${event.mission}`);
    return {
      id: idOf(i + 1),
      verb: event.verb,
      mission: mission.id,
      place: mission.place,
      occurrence_date: event.date,
      occurred_at: `${event.date}T${event.time}:00${OFFSET}`,
      source: "form",
      command_id: idOf(i + 1001),
      batch_id: null,
      reverts: null,
      created_date: `${event.date}T${event.time}:00${OFFSET}`,
    } as EventRead;
  });
  const world = joinWorld({
    missions,
    places,
    chapters,
    events,
    now: new Date(`${phrase.now}:00${OFFSET}`),
    timezone: sample.timezone,
    position: sample.position,
  });
  return buildSnapshot(world as Parameters<typeof buildSnapshot>[0]);
}

const phrases: Phrase[] = JSON.parse(readFileSync(join(HERE, "phrases.json"), "utf8"));
mkdirSync(join(HERE, ".build"), { recursive: true });
writeFileSync(
  join(HERE, ".build/snapshots.json"),
  JSON.stringify(Object.fromEntries(phrases.map((p) => [p.id, snapshotOf(p)]))) + "\n",
);
console.log(`snapshots: ${phrases.length} phrases -> evals/voice/.build/snapshots.json`);
