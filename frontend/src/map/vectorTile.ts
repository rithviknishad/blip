/**
 * Cuts vector tiles, the format of the map's files. Two things need it:
 *
 * - Below zoom 10 a tile is bigger than an area. What lies outside the unlocked
 *   ground is cut away, or it would end in hard lines in the middle of locked
 *   ground, and names would stand twice.
 * - Above the last zoom of a file, a part of its last tile is made bigger.
 *
 * https://github.com/mapbox/vector-tile-spec/tree/master/2.1
 */

const POINT = 1;
const LINE = 2;
const POLYGON = 3;

/** A part reaches this far over the edge of its tile, so that no edge shows. */
const BUFFER = 128;

/** Left, top, right, bottom, where 0 to 1 is the tile. */
export type Box = readonly [number, number, number, number];

export interface Feature {
  /** Pairs of places in the keys and the values. */
  tags: number[];
  type: number;
  /** Points, lines or rings, each as x, y, x, y, ... A ring is not closed. */
  parts: number[][];
  /** What each part covers, and then all of them, in the units of the tile. */
  boxes: Box[];
  box: Box;
}

export interface Layer {
  name: Uint8Array;
  version: number;
  extent: number;
  keys: Uint8Array[];
  values: Uint8Array[];
  features: Feature[];
}

export type VectorTile = Layer[];

/* ---------- reading ---------- */

class Reader {
  private readonly bytes: Uint8Array;
  private at: number;
  readonly end: number;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.at = 0;
    this.end = bytes.length;
  }

  get more() {
    return this.at < this.end;
  }

  number() {
    let value = 0;
    let worth = 1;
    for (;;) {
      const byte = this.bytes[this.at++]!;
      value += (byte & 127) * worth;
      if (byte < 128) return value;
      worth *= 128;
    }
  }

  part() {
    const length = this.number();
    this.at += length;
    return this.bytes.subarray(this.at - length, this.at);
  }

  skip(wire: number) {
    if (wire === 0) this.number();
    else if (wire === 2) this.part();
    else this.at += wire === 1 ? 8 : 4;
  }
}

/** Calls `take` for each field, which reads it and says so with true. */
function fields(
  bytes: Uint8Array,
  take: (field: number, reader: Reader) => boolean,
) {
  const reader = new Reader(bytes);
  while (reader.more) {
    const tag = reader.number();
    if (!take(tag >> 3, reader)) reader.skip(tag & 7);
  }
}

function boxOf(part: number[]): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < part.length; i += 2) {
    left = Math.min(left, part[i]!);
    right = Math.max(right, part[i]!);
    top = Math.min(top, part[i + 1]!);
    bottom = Math.max(bottom, part[i + 1]!);
  }
  return [left, top, right, bottom];
}

/** What several boxes cover. A box is two points, its corners. */
const around = (boxes: readonly Box[]) => boxOf(boxes.flat());

function readParts(bytes: Uint8Array) {
  const reader = new Reader(bytes);
  const parts: number[][] = [];
  let part: number[] = [];
  let [x, y] = [0, 0];
  while (reader.more) {
    const command = reader.number();
    if ((command & 7) === 7) continue; // a ring is closed here, and always is
    for (let points = command >> 3; points > 0; points--) {
      const dx = reader.number();
      const dy = reader.number();
      x += (dx >>> 1) ^ -(dx & 1);
      y += (dy >>> 1) ^ -(dy & 1);
      if ((command & 7) === 1) parts.push((part = []));
      part.push(x, y);
    }
  }
  return parts;
}

function readFeature(bytes: Uint8Array): Feature {
  const tags: number[] = [];
  let type = 0;
  let geometry = new Uint8Array();
  fields(bytes, (field, reader) => {
    if (field === 2) {
      const list = new Reader(reader.part());
      while (list.more) tags.push(list.number());
    } else if (field === 3) type = reader.number();
    else if (field === 4) geometry = reader.part() as typeof geometry;
    else return false;
    return true;
  });
  const parts = readParts(geometry);
  const boxes = parts.map(boxOf);
  return { tags, type, parts, boxes, box: around(boxes) };
}

function readLayer(bytes: Uint8Array): Layer {
  const layer: Layer = {
    name: new Uint8Array(),
    version: 1,
    extent: 4096,
    keys: [],
    values: [],
    features: [],
  };
  fields(bytes, (field, reader) => {
    if (field === 1) layer.name = reader.part();
    else if (field === 2) layer.features.push(readFeature(reader.part()));
    else if (field === 3) layer.keys.push(reader.part());
    else if (field === 4) layer.values.push(reader.part());
    else if (field === 5) layer.extent = reader.number();
    else if (field === 15) layer.version = reader.number();
    else return false;
    return true;
  });
  return layer;
}

const words = new TextDecoder();

/** The name of a layer, without reading what is in it. */
function nameOf(layer: Uint8Array) {
  let name = "";
  fields(layer, (field, reader) => {
    if (field !== 1) return false;
    name = words.decode(reader.part());
    return true;
  });
  return name;
}

/** A tile, or only its layer with this name, which is much less work. */
export function readTile(data: ArrayBuffer, only?: string): VectorTile {
  const layers: Layer[] = [];
  fields(new Uint8Array(data), (field, reader) => {
    if (field !== 3) return false;
    const layer = reader.part();
    if (only === undefined || nameOf(layer) === only)
      layers.push(readLayer(layer));
    return true;
  });
  return layers;
}

/** One of the values of a layer: "yes", or "true". A number has no text. */
export function textOf(value: Uint8Array) {
  let text = "";
  fields(value, (field, reader) => {
    if (field === 1) text = words.decode(reader.part());
    else if (field === 7) text = String(reader.number() === 1);
    else return false;
    return true;
  });
  return text;
}

/* ---------- cutting ---------- */

const holds = (box: Box, x: number, y: number) =>
  x >= box[0] && y >= box[1] && x < box[2] && y < box[3];
const covers = (outer: Box, inner: Box) =>
  outer[0] <= inner[0] &&
  outer[1] <= inner[1] &&
  outer[2] >= inner[2] &&
  outer[3] >= inner[3];
const touch = (a: Box, b: Box) =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** The part of a ring on one side of a line. `axis` 0 is x, `side` 1 keeps less. */
function ringBeside(ring: number[], axis: 0 | 1, edge: number, side: 1 | -1) {
  const kept: number[] = [];
  const last = ring.length - 2;
  for (let i = 0, j = last; i <= last; j = i, i += 2) {
    const [from, to] = [ring[j + axis]!, ring[i + axis]!];
    const wasIn = (edge - from) * side >= 0;
    const isIn = (edge - to) * side >= 0;
    if (wasIn !== isIn) {
      const share = (edge - from) / (to - from);
      const other = 1 - axis;
      const across =
        ring[j + other]! + (ring[i + other]! - ring[j + other]!) * share;
      if (axis === 0) kept.push(edge, across);
      else kept.push(across, edge);
    }
    if (isIn) kept.push(ring[i]!, ring[i + 1]!);
  }
  return kept;
}

function ringIn(ring: number[], [left, top, right, bottom]: Box) {
  const narrow = ringBeside(ringBeside(ring, 0, left, -1), 0, right, 1);
  return ringBeside(ringBeside(narrow, 1, top, -1), 1, bottom, 1);
}

/** Where a segment runs inside a box, from 0 to 1, or null. */
function runIn(box: Box, x: number, y: number, dx: number, dy: number) {
  let enter = 0;
  let leave = 1;
  for (let axis = 0; axis < 2; axis++) {
    const [at, by] = axis ? [y, dy] : [x, dx];
    const [low, high] = [box[axis]!, box[axis + 2]!];
    if (by === 0) {
      if (at < low || at > high) return null;
      continue;
    }
    const [one, two] = [(low - at) / by, (high - at) / by];
    enter = Math.max(enter, Math.min(one, two));
    leave = Math.min(leave, Math.max(one, two));
  }
  return enter < leave ? ([enter, leave] as const) : null;
}

/** The parts of a line inside any of the boxes. It goes on from one to the next. */
function linesIn(line: number[], boxes: readonly Box[]) {
  const lines: number[][] = [];
  const [left, top, right, bottom] = around(boxes);
  let open: number[] | null = null;
  for (let i = 2; i < line.length; i += 2) {
    const x = line[i - 2]!;
    const y = line[i - 1]!;
    const toX = line[i]!;
    const toY = line[i + 1]!;
    // Most of a long line is far from the boxes.
    if (
      (x < left && toX < left) ||
      (x > right && toX > right) ||
      (y < top && toY < top) ||
      (y > bottom && toY > bottom)
    ) {
      open = null;
      continue;
    }
    const [dx, dy] = [toX - x, toY - y];
    const runs = boxes
      .map((box) => runIn(box, x, y, dx, dy))
      .filter((run) => run !== null)
      .sort((a, b) => a[0] - b[0]);
    let reached = 0;
    for (const [enter, leave] of runs) {
      if (leave <= reached && open) continue;
      if (enter > reached || !open) {
        open = [x + dx * enter, y + dy * enter];
        lines.push(open);
      }
      open.push(x + dx * leave, y + dy * leave);
      reached = leave;
    }
    if (reached < 1) open = null;
  }
  return lines;
}

/** What lies in the boxes, which do not overlap. */
function partsIn({ type, parts, boxes: covered }: Feature, boxes: Box[]) {
  if (type === POINT)
    return parts.filter(([x, y]) => boxes.some((box) => holds(box, x!, y!)));
  if (type === LINE)
    return parts.flatMap((line, i) => {
      const near = boxes.filter((box) => touch(box, covered[i]!));
      if (!near.length) return [];
      const whole = near.some((box) => covers(box, covered[i]!));
      return whole ? [line] : linesIn(line, near);
    });
  // Box by box, because a hole has to come right after the ring that it is in.
  return boxes.flatMap((box) =>
    parts
      .filter((_, i) => touch(box, covered[i]!))
      .map((ring) => ringIn(ring, box)),
  );
}

/** Moved and scaled, on whole numbers, without points that fall together. */
function placed(part: number[], scale: number, left: number, top: number) {
  const points: number[] = [];
  for (let i = 0; i < part.length; i += 2) {
    const x = Math.round((part[i]! - left) * scale);
    const y = Math.round((part[i + 1]! - top) * scale);
    const end = points.length;
    if (!end || x !== points[end - 2] || y !== points[end - 1])
      points.push(x, y);
  }
  return points;
}

/** Twice the size of a ring. A ring without a size is a line, and draws nothing. */
function sizeOf(ring: number[]) {
  let sum = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    sum += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!;
  return Math.abs(sum);
}

const draws = (type: number) => (part: number[]) =>
  type === POINT ||
  (type === LINE ? part.length > 2 : part.length > 4 && sizeOf(part) > 0);

/* ---------- writing ---------- */

class Writer {
  private bytes = new Uint8Array(1024);
  private at = 0;

  private room(length: number) {
    if (this.at + length <= this.bytes.length) return;
    const bigger = new Uint8Array(
      Math.max(this.bytes.length * 2, this.at + length),
    );
    bigger.set(this.bytes);
    this.bytes = bigger;
  }

  number(value: number) {
    this.room(10);
    while (value > 127) {
      this.bytes[this.at++] = (value % 128) | 128;
      value = Math.floor(value / 128);
    }
    this.bytes[this.at++] = value;
    return this;
  }

  /** A field with bytes in it. */
  part(field: number, bytes: Uint8Array) {
    this.number(field * 8 + 2).number(bytes.length);
    this.room(bytes.length);
    this.bytes.set(bytes, this.at);
    this.at += bytes.length;
    return this;
  }

  get written() {
    return this.bytes.subarray(0, this.at);
  }
}

function writeParts(type: number, parts: number[][]) {
  const to = new Writer();
  let [x, y] = [0, 0];
  const move = (part: number[], from: number, until: number) => {
    for (let i = from; i < until; i += 2) {
      const [dx, dy] = [part[i]! - x, part[i + 1]! - y];
      to.number(((dx << 1) ^ (dx >> 31)) >>> 0);
      to.number(((dy << 1) ^ (dy >> 31)) >>> 0);
      x = part[i]!;
      y = part[i + 1]!;
    }
  };
  if (type === POINT) {
    to.number(parts.length * 8 + 1);
    for (const point of parts) move(point, 0, 2);
    return to.written;
  }
  for (const part of parts) {
    to.number(8 + 1);
    move(part, 0, 2);
    to.number((part.length / 2 - 1) * 8 + 2);
    move(part, 2, part.length);
    if (type === POLYGON) to.number(8 + 7);
  }
  return to.written;
}

/** Only the keys and values that are still in use, each once. */
class Words {
  readonly used: Uint8Array[] = [];
  private readonly places = new Map<number, number>();
  private readonly all: Uint8Array[];

  constructor(all: Uint8Array[]) {
    this.all = all;
  }

  place(old: number) {
    let place = this.places.get(old);
    if (place === undefined) {
      place = this.used.push(this.all[old]!) - 1;
      this.places.set(old, place);
    }
    return place;
  }
}

/* ---------------------------- */

export interface Cut {
  /** The piece of the tile that is wanted. The whole tile is `[0, 0, 1, 1]`. */
  piece?: Box;
  /** Keep only what lies in these parts of the piece. */
  keep?: readonly Box[];
  /** Leave out the points, which are the names, that lie in these parts. */
  nameless?: readonly Box[];
}

const WHOLE: Box = [0, 0, 1, 1];

/** A piece of a tile, as a tile of its own. */
export function cutTile(
  tile: VectorTile,
  { piece = WHOLE, keep = [WHOLE], nameless = [] }: Cut,
): ArrayBuffer {
  const file = new Writer();
  const share = piece[2] - piece[0];
  for (const { name, version, extent, keys, values, features } of tile) {
    // Everything is cut in the units of the big tile, and then placed.
    const [left, top] = [piece[0] * extent, piece[1] * extent];
    const edge = BUFFER / extent;
    const toUnits = (box: Box) =>
      box.map(
        (at, side) => (side % 2 ? top : left) + at * share * extent,
      ) as unknown as Box;
    // What reaches the edge of the tile goes on into the next one.
    const boxes = keep.map((box) =>
      toUnits([
        box[0] <= 0 ? -edge : box[0],
        box[1] <= 0 ? -edge : box[1],
        box[2] >= 1 ? 1 + edge : box[2],
        box[3] >= 1 ? 1 + edge : box[3],
      ]),
    );
    const quiet = nameless.map(toUnits);
    const layer = new Writer();
    const usedKeys = new Words(keys);
    const usedValues = new Words(values);
    let count = 0;

    for (const old of features) {
      if (!boxes.some((box) => touch(box, old.box))) continue;
      let found = partsIn(old, boxes);
      if (old.type === POINT && quiet.length)
        found = found.filter(
          ([x, y]) => !quiet.some((box) => holds(box, x!, y!)),
        );
      const parts = found
        .map((part) => placed(part, 1 / share, left, top))
        .filter(draws(old.type));
      if (!parts.length) continue;

      const tags = new Writer();
      old.tags.forEach((tag, i) =>
        tags.number((i % 2 ? usedValues : usedKeys).place(tag)),
      );
      layer.part(
        2,
        new Writer()
          .part(2, tags.written)
          .number(3 * 8)
          .number(old.type)
          .part(4, writeParts(old.type, parts)).written,
      );
      count++;
    }
    if (!count) continue;
    layer.part(1, name);
    for (const key of usedKeys.used) layer.part(3, key);
    for (const value of usedValues.used) layer.part(4, value);
    layer.number(5 * 8).number(extent);
    layer.number(15 * 8).number(version);
    file.part(3, layer.written);
  }
  return file.written.slice().buffer;
}
