import { positionAtom } from "@/atoms/position";
import { localDateTime } from "@/engine/time";
import type { DevicePosition } from "@/lib/geolocation";
import type { ChapterRead } from "@/types/chapter/chapter";
import { queries } from "@/Utils/request/queries";
import { nowAtom } from "@/world/clock";
import {
  joinFrame,
  withPosition,
  type Frame,
  type FrameInput,
} from "@/world/joinWorld";
import type { World } from "@/world/types";
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useMemo } from "react";

const NO_CHAPTERS: ChapterRead[] = [];

/** The timezone of the device, used until the user's own has loaded. */
const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Each step remembers its last answer. Callers that ask with the same objects
// get the same answer back, so the work is done once for all of them.

let lastFrame: { input: FrameInput; frame: Frame } | null = null;

/** The world without the position, derived again only when an input changes. */
function frameFor(input: FrameInput): Frame {
  const last = lastFrame;
  if (
    last &&
    last.input.missions === input.missions &&
    last.input.chapters === input.chapters &&
    last.input.places === input.places &&
    last.input.events === input.events &&
    last.input.now === input.now &&
    last.input.timezone === input.timezone
  )
    return last.frame;
  const frame = joinFrame(input);
  lastFrame = { input, frame };
  return frame;
}

interface Answer {
  frame: Frame | null;
  position: DevicePosition | null;
  failed: boolean;
  now: Date;
  timezone: string;
  world: World;
}

let lastAnswer: Answer | null = null;

/** The whole answer. Distances are joined again only when the position changes. */
function answerFor(answer: Omit<Answer, "world">): World {
  const last = lastAnswer;
  if (
    last &&
    last.frame === answer.frame &&
    last.position === answer.position &&
    last.failed === answer.failed &&
    last.now === answer.now &&
    last.timezone === answer.timezone
  )
    return last.world;

  const { frame, position, failed, now, timezone } = answer;
  const world: World = frame
    ? { ready: true, failed: false, ...withPosition(frame, position) }
    : {
        ready: false,
        failed,
        now: now.toISOString(),
        local_now: localDateTime(now.toISOString(), timezone),
        timezone,
        missions: [],
        chapters: [],
        focus: null,
        places: [],
        position: position
          ? { latitude: position.latitude, longitude: position.longitude }
          : null,
      };
  lastAnswer = { ...answer, world };
  return world;
}

/**
 * Everything on the map right now. It changes when data changes, when the user
 * moves, and at least twice a minute. Every caller that asks at the same time
 * gets the same object.
 */
export function useWorld(): World {
  const missions = useQuery(queries.missions());
  // They change what comes first, not what is there, so nothing waits for them.
  const chapters = useQuery(queries.chapters()).data ?? NO_CHAPTERS;
  const places = useQuery(queries.places());
  const events = useQuery(queries.events());
  const me = useQuery(queries.me());
  const position = useAtomValue(positionAtom);
  const now = useAtomValue(nowAtom);

  const queried = [missions, places, events, me];
  const ready = queried.every((query) => query.data !== undefined);
  // Failed only while nothing is saved and a try has already gone wrong.
  const failed =
    !ready &&
    queried.some(
      (query) => query.data === undefined && query.errorUpdateCount > 0,
    );
  const timezone = me.data?.timezone ?? deviceTimezone();

  const frame = useMemo(
    () =>
      ready && missions.data && places.data && events.data && me.data
        ? frameFor({
            missions: missions.data,
            chapters,
            places: places.data,
            events: events.data,
            now,
            timezone: me.data.timezone,
          })
        : null,
    [ready, missions.data, chapters, places.data, events.data, me.data, now],
  );

  return useMemo(
    () =>
      answerFor({
        frame,
        position,
        failed,
        now,
        timezone,
      }),
    [frame, position, failed, now, timezone],
  );
}
