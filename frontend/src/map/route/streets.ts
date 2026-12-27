/** The streets of a tile, out of the same file that the map is drawn from. */
import { TILE } from "@/map/route/units";
import { readTile, textOf } from "@/map/vectorTile";

/** What is known of a line, as bits. */
export const FOOT = 1;
export const CAR = 2;
/** Only from its first point to its last. */
export const ONE_WAY = 4;
/** On a bridge or in a tunnel it meets nothing that it crosses. */
export const BRIDGE = 8;
export const TUNNEL = 16;
/** It goes on in the next tile, so this is not where the street ends. */
export const FIRST_IS_CUT = 32;
export const LAST_IS_CUT = 64;
/** Nobody gets on or off on the open water. */
export const FERRY = 128;

/** Lines as plain numbers, so that a hundred tiles need little memory. */
export interface Streets {
  /** x, y, x, y, ... of all lines, one after the other, in units. */
  points: Float64Array;
  /** Where each line ends in there, counted in points. */
  ends: Int32Array;
  /** The bits of each line. */
  bits: Uint8Array;
  /** How fast a car is there, in metres per second. */
  speeds: Uint8Array;
}

/** Who may use what, and how fast a car usually is. Rails and runways are not here. */
const KINDS: Record<string, { bits: number; speed: number }> = {
  highway: { bits: CAR, speed: 25 },
  major_road: { bits: FOOT | CAR, speed: 12 },
  minor_road: { bits: FOOT | CAR, speed: 7 },
  other: { bits: FOOT | CAR, speed: 5 },
  path: { bits: FOOT, speed: 1 },
  ferry: { bits: FOOT | CAR | FERRY, speed: 5 },
};
/** The fastest of them. */
export const TOP_SPEED = 25;

const NOBODY = new Set(["no", "private"]);
const FORWARD = new Set(["yes", "true", "1"]);
const BACKWARD = new Set(["-1", "reverse"]);

/** Where a line from a to b runs inside the tile, from 0 to 1, or null. */
function runInTile(ax: number, ay: number, bx: number, by: number) {
  let enter = 0;
  let leave = 1;
  for (const [at, step] of [
    [ax, bx - ax],
    [ay, by - ay],
  ] as const) {
    if (step === 0) {
      if (at < 0 || at > TILE) return null;
      continue;
    }
    const [one, two] = [-at / step, (TILE - at) / step];
    enter = Math.max(enter, Math.min(one, two));
    leave = Math.min(leave, Math.max(one, two));
  }
  return enter < leave ? ([enter, leave] as const) : null;
}

/** Right on the edge of the tile, or the tile next to it would not find it. */
const tidy = (at: number) => {
  const whole = Math.round(at);
  return Math.abs(at - whole) < 1e-6 ? whole : at;
};

/**
 * Reads one tile. A tile also has the streets around it, up to a little beyond its
 * edge. They are cut off there, or every street at an edge would be there twice.
 */
export function streetsOf(data: ArrayBuffer, x: number, y: number): Streets {
  const [left, top] = [x * TILE, y * TILE];
  const points: number[] = [];
  const ends: number[] = [];
  const allBits: number[] = [];
  const speeds: number[] = [];

  /** Adds the parts of a line that lie inside. */
  const add = (line: number[], bits: number, speed: number) => {
    let open = false;
    /** What came before the next point lies in another tile. */
    let cut = 0;
    const close = (how: number) => {
      if (!open) return;
      open = false;
      ends.push(points.length / 2);
      allBits[allBits.length - 1]! |= how;
    };
    for (let i = 2; i < line.length; i += 2) {
      const [ax, ay] = [line[i - 2]!, line[i - 1]!];
      const [dx, dy] = [line[i]! - ax, line[i + 1]! - ay];
      if (dx === 0 && dy === 0) continue;
      const run = runInTile(ax, ay, ax + dx, ay + dy);
      if (!run) {
        close(LAST_IS_CUT);
        cut = FIRST_IS_CUT;
        continue;
      }
      const [enter, leave] = run;
      if (!open) {
        open = true;
        allBits.push(bits | (enter > 0 ? FIRST_IS_CUT : cut));
        speeds.push(speed);
        points.push(left + tidy(ax + dx * enter), top + tidy(ay + dy * enter));
      }
      points.push(left + tidy(ax + dx * leave), top + tidy(ay + dy * leave));
      if (leave < 1) {
        close(LAST_IS_CUT);
        cut = FIRST_IS_CUT;
      }
    }
    close(0);
  };

  for (const { features, keys, values, extent } of readTile(data, "roads")) {
    const names = keys.map((key) => new TextDecoder().decode(key));
    const texts = values.map(textOf);
    for (const { tags, type, parts } of features) {
      if (type !== 2) continue;
      const about: Record<string, string> = {};
      for (let i = 0; i < tags.length; i += 2)
        about[names[tags[i]!]!] = texts[tags[i + 1]!]!;
      const kind = KINDS[about.kind ?? ""];
      if (!kind || NOBODY.has(about.access ?? "")) continue;
      let { bits } = kind;
      if (about.kind_detail === "pedestrian") bits &= ~CAR;
      if (about.is_bridge === "true") bits |= BRIDGE;
      else if (about.is_tunnel === "true") bits |= TUNNEL;
      const back = BACKWARD.has(about.oneway ?? "");
      if (back || FORWARD.has(about.oneway ?? "")) bits |= ONE_WAY;
      for (const part of parts) {
        const line =
          extent === TILE ? part : part.map((at) => (at * TILE) / extent);
        add(back ? backwards(line) : line, bits, kind.speed);
      }
    }
  }
  return {
    points: Float64Array.from(points),
    ends: Int32Array.from(ends),
    bits: Uint8Array.from(allBits),
    speeds: Uint8Array.from(speeds),
  };
}

function backwards(line: readonly number[]) {
  const turned: number[] = [];
  for (let i = line.length - 2; i >= 0; i -= 2)
    turned.push(line[i]!, line[i + 1]!);
  return turned;
}
