/**
 * Joins the streets of some tiles to one network. The tiles are made for drawing:
 * where streets meet, they have lost many of the points that they shared. So streets
 * are joined where they cross on the same level, and where one of them ends at another.
 */
import {
  BRIDGE,
  CAR,
  FERRY,
  FIRST_IS_CUT,
  FOOT,
  LAST_IS_CUT,
  ONE_WAY,
  TUNNEL,
  type Streets,
} from "@/map/route/streets";
import { TILE } from "@/map/route/units";

export type By = "foot" | "car";

/** Places that are joined by edges. Everything is counted in units and by number. */
export interface Network {
  /** Where each place is. */
  x: Float64Array;
  y: Float64Array;
  /** The edges, each from one place to another. */
  from: Int32Array;
  to: Int32Array;
  /** The time that an edge takes, in units at a metre per second. */
  cost: Float64Array;
  /** 1 for an edge that goes only from `from` to `to`. */
  oneWay: Uint8Array;
  /** 1 for an edge on the water, which can be used only from end to end. */
  ferry: Uint8Array;
}

/** A street that ends this close to another one ends there. Up to 4 metres. */
const NEAR = 12;
/** Points on two streets that are this close are one point, whatever was rounded. */
const SAME = 1.5;
/** The side of a cell of the grid in which neighbours are looked for. */
const CELL = 256;

/** A list of numbers that grows. */
class Numbers {
  private values = new Float64Array(4096);
  length = 0;

  push(value: number) {
    if (this.length === this.values.length) {
      const more = new Float64Array(this.length * 2);
      more.set(this.values);
      this.values = more;
    }
    this.values[this.length] = value;
    return this.length++;
  }

  at(i: number) {
    return this.values[i]!;
  }

  get all() {
    return this.values.subarray(0, this.length);
  }
}

/** Every line that can be used, as points in a row. The last of a line has no step. */
function pointsOf(tiles: readonly Streets[], by: By) {
  const mine = by === "car" ? CAR : FOOT;
  let most = 0;
  for (const { points } of tiles) most += points.length / 2;
  const x = new Float64Array(most);
  const y = new Float64Array(most);
  /** The bits of the line, and in each case only at its first or last point. */
  const bits = new Uint8Array(most);
  const speed = new Uint8Array(most);
  const first = new Uint8Array(most);
  const last = new Uint8Array(most);
  let count = 0;
  for (const tile of tiles) {
    let start = 0;
    tile.ends.forEach((end, line) => {
      const from = start;
      start = end;
      if (!(tile.bits[line]! & mine)) return;
      first[count] = 1;
      for (let i = from; i < end; i++) {
        x[count] = tile.points[2 * i]!;
        y[count] = tile.points[2 * i + 1]!;
        bits[count] = tile.bits[line]!;
        speed[count] = by === "car" ? tile.speeds[line]! : 1;
        count++;
      }
      last[count - 1] = 1;
    });
  }
  return { count, x, y, bits, speed, first, last };
}

type Points = ReturnType<typeof pointsOf>;

/** Puts each step in every cell that it may touch, or come near to. */
function gridOf({ count, x, y, last }: Points) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    left = Math.min(left, x[i]!);
    right = Math.max(right, x[i]!);
    top = Math.min(top, y[i]!);
    bottom = Math.max(bottom, y[i]!);
  }
  const wide = count ? Math.floor((right - left) / CELL) + 1 : 0;
  const high = count ? Math.floor((bottom - top) / CELL) + 1 : 0;
  const column = (at: number) =>
    Math.min(wide - 1, Math.max(0, Math.floor((at - left) / CELL)));
  const row = (at: number) =>
    Math.min(high - 1, Math.max(0, Math.floor((at - top) / CELL)));
  const cellAt = (atX: number, atY: number) => row(atY) * wide + column(atX);

  // Written out number by number, here and below: these lines run for every step of
  // every street, and lists of two would take most of the time.
  const starts = new Int32Array(wide * high + 1);
  let steps = new Int32Array(0);
  /** First counts the steps in each cell, and then puts them in. */
  const fill = (filled: Int32Array | null) => {
    for (let i = 0; i < count; i++) {
      if (last[i]) continue;
      const ax = x[i]!;
      const bx = x[i + 1]!;
      const ay = y[i]!;
      const by = y[i + 1]!;
      const fromColumn = column(Math.min(ax, bx) - NEAR);
      const toColumn = column(Math.max(ax, bx) + NEAR);
      const toRow = row(Math.max(ay, by) + NEAR);
      for (let r = row(Math.min(ay, by) - NEAR); r <= toRow; r++)
        for (let c = fromColumn; c <= toColumn; c++)
          if (filled) steps[filled[r * wide + c]!++] = i;
          else starts[r * wide + c + 1]!++;
    }
  };
  fill(null);
  for (let cell = 0; cell < wide * high; cell++)
    starts[cell + 1]! += starts[cell]!;
  steps = new Int32Array(starts[wide * high]!);
  fill(starts.slice());
  return { cells: wide * high, starts, steps, cellAt };
}

export function networkOf(tiles: readonly Streets[], by: By): Network {
  const points = pointsOf(tiles, by);
  const { count, x, y, bits, speed, first, last } = points;
  const placeX = new Numbers();
  const placeY = new Numbers();
  const newPlace = (atX: number, atY: number) => {
    placeX.push(atX);
    return placeY.push(atY);
  };
  const level = (i: number) => bits[i]! & (BRIDGE | TUNNEL);
  const isCut = (i: number) =>
    (first[i] && bits[i]! & FIRST_IS_CUT) ||
    (last[i] && bits[i]! & LAST_IS_CUT);

  /* The place of each point. Points at the same spot share one, but a bridge and
     the street below it do not, unless one of them ends there. */
  const place = new Int32Array(count);
  const size = 2 ** Math.ceil(Math.log2(count * 2 + 2));
  const table = new Int32Array(size).fill(-1);
  const ends: number[] = [];
  const cuts: number[] = [];
  const classOf = (i: number) => (first[i] || last[i] ? 1 : level(i));
  for (let i = 0; i < count; i++) {
    if (isCut(i)) {
      cuts.push(i);
      place[i] = newPlace(x[i]!, y[i]!);
      continue;
    }
    if (first[i] || last[i]) ends.push(i);
    let slot =
      (Math.imul(x[i]!, 73_856_093) ^
        Math.imul(y[i]!, 19_349_663) ^
        Math.imul(classOf(i), 83_492_791)) &
      (size - 1);
    for (;;) {
      const other = table[slot]!;
      if (other < 0) {
        table[slot] = i;
        place[i] = newPlace(x[i]!, y[i]!);
        break;
      }
      if (
        x[other] === x[i] &&
        y[other] === y[i] &&
        classOf(other) === classOf(i)
      ) {
        place[i] = place[other]!;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }

  /* Where the streets meet: places in the middle of a step, and pairs of places. */
  const onStep = new Numbers();
  const onShare = new Numbers();
  const onPlace = new Numbers();
  const linkFrom = new Numbers();
  const linkTo = new Numbers();
  const put = (step: number, share: number, at: number) => {
    onStep.push(step);
    onShare.push(share);
    onPlace.push(at);
  };
  const link = (a: number, b: number) => {
    const before = linkFrom.length - 1;
    if (a === b) return;
    if (before >= 0 && linkFrom.at(before) === a && linkTo.at(before) === b)
      return;
    linkFrom.push(a);
    linkTo.push(b);
  };
  /** The end of a step that lies at this share of it, or -1 in the middle. */
  const endAt = (i: number, share: number, length: number) =>
    share * length < SAME
      ? place[i]!
      : (1 - share) * length < SAME
        ? place[i + 1]!
        : -1;

  const { cells, starts, steps, cellAt } = gridOf(points);
  for (let cell = 0; cell < cells; cell++) {
    const past = starts[cell + 1]!;
    for (let one = starts[cell]!; one < past; one++) {
      const a = steps[one]!;
      const ax = x[a]!;
      const ay = y[a]!;
      const adx = x[a + 1]! - ax;
      const ady = y[a + 1]! - ay;
      const aLength = Math.sqrt(adx * adx + ady * ady);
      const aSlack = SAME / aLength;
      const aFrom = place[a]!;
      const aTo = place[a + 1]!;
      const aLevel = level(a);
      for (let two = one + 1; two < past; two++) {
        const b = steps[two]!;
        if (level(b) !== aLevel) continue;
        const bx = x[b]!;
        const by = y[b]!;
        const bdx = x[b + 1]! - bx;
        const bdy = y[b + 1]! - by;
        const across = adx * bdy - ady * bdx;
        if (across === 0) continue;
        const s = ((bx - ax) * bdy - (by - ay) * bdx) / across;
        const t = ((bx - ax) * ady - (by - ay) * adx) / across;
        if (s < -aSlack || s > 1 + aSlack) continue;
        const bLength = Math.sqrt(bdx * bdx + bdy * bdy);
        const bSlack = SAME / bLength;
        if (t < -bSlack || t > 1 + bSlack) continue;
        const bFrom = place[b]!;
        const bTo = place[b + 1]!;
        if (aFrom === bFrom || aFrom === bTo || aTo === bFrom || aTo === bTo)
          continue;
        const atX = ax + s * adx;
        const atY = ay + s * ady;
        // Both may lie in several cells, but they cross in one.
        if (cellAt(atX, atY) !== cell) continue;
        const aEnd = endAt(a, s, aLength);
        const bEnd = endAt(b, t, bLength);
        if (aEnd >= 0 && bEnd >= 0) link(aEnd, bEnd);
        else if (aEnd >= 0) put(b, t, aEnd);
        else if (bEnd >= 0) put(a, s, bEnd);
        else {
          const crossing = newPlace(atX, atY);
          put(a, s, crossing);
          put(b, t, crossing);
        }
      }
    }
  }

  for (const end of ends) {
    const [ex, ey, own] = [x[end]!, y[end]!, place[end]!];
    const cell = cellAt(ex, ey);
    for (let one = starts[cell]!; one < starts[cell + 1]!; one++) {
      const i = steps[one]!;
      if (place[i] === own || place[i + 1] === own) continue;
      const dx = x[i + 1]! - x[i]!;
      const dy = y[i + 1]! - y[i]!;
      const square = dx * dx + dy * dy;
      const along = ((ex - x[i]!) * dx + (ey - y[i]!) * dy) / square;
      const share = Math.min(1, Math.max(0, along));
      const atX = x[i]! + share * dx;
      const atY = y[i]! + share * dy;
      if (Math.hypot(atX - ex, atY - ey) > NEAR) continue;
      let there = endAt(i, share, Math.sqrt(square));
      if (there < 0) {
        there = newPlace(atX, atY);
        put(i, share, there);
      }
      link(own, there);
    }
  }
  joinTiles(points, cuts, level, (a, b) => link(place[a]!, place[b]!));

  /* The edges: each step from place to place, and the links. */
  const from = new Numbers();
  const to = new Numbers();
  const cost = new Numbers();
  const oneWay = new Numbers();
  const ferry = new Numbers();
  const edge = (a: number, b: number, pace: number, how: number) => {
    if (a === b) return;
    from.push(a);
    to.push(b);
    cost.push(
      Math.hypot(placeX.at(a) - placeX.at(b), placeY.at(a) - placeY.at(b)) /
        pace,
    );
    oneWay.push(by === "car" && how & ONE_WAY ? 1 : 0);
    ferry.push(how & FERRY ? 1 : 0);
  };
  const order = Uint32Array.from(onStep.all.keys()).sort(
    (a, b) => onStep.at(a) - onStep.at(b) || onShare.at(a) - onShare.at(b),
  );
  let next = 0;
  for (let i = 0; i < count; i++) {
    if (last[i]) continue;
    let at = place[i]!;
    for (; next < order.length && onStep.at(order[next]!) === i; next++) {
      const there = onPlace.at(order[next]!);
      edge(at, there, speed[i]!, bits[i]!);
      at = there;
    }
    edge(at, place[i + 1]!, speed[i]!, bits[i]!);
  }
  const walk = by === "car" ? 5 : 1;
  for (let i = 0; i < linkFrom.length; i++)
    edge(linkFrom.at(i), linkTo.at(i), walk, 0);

  return {
    x: placeX.all,
    y: placeY.all,
    from: Int32Array.from(from.all),
    to: Int32Array.from(to.all),
    cost: cost.all,
    oneWay: Uint8Array.from(oneWay.all),
    ferry: Uint8Array.from(ferry.all),
  };
}

/** Joins each street that was cut at the edge of a tile with its other part. */
function joinTiles(
  { x, y, first }: Points,
  cuts: readonly number[],
  level: (i: number) => number,
  join: (a: number, b: number) => void,
) {
  /** The cuts along each line between tiles, in their order along it. */
  const seams = new Map<string, number[]>();
  for (const i of cuts)
    for (const [axis, across] of [x, y].entries())
      if (across[i]! % TILE === 0) {
        const key = `${axis}/${across[i]}`;
        const seam = seams.get(key);
        if (seam) seam.push(i);
        else seams.set(key, [i]);
      }
  for (const [key, seam] of seams) {
    const [across, along] = key.startsWith("0") ? [x, y] : [y, x];
    /** Whether the street comes from the left of the seam, or from above. */
    const isBefore = (i: number) =>
      across[first[i] ? i + 1 : i - 1]! < across[i]!;
    seam.sort((a, b) => along[a]! - along[b]!);
    seam.forEach((a, at) => {
      // The nearest one on the other side, looking both ways along the seam.
      let nearest = -1;
      let distance = NEAR;
      for (const step of [-1, 1])
        for (let j = at + step; j >= 0 && j < seam.length; j += step) {
          const b = seam[j]!;
          const apart = Math.abs(along[b]! - along[a]!);
          if (apart > distance) break;
          if (level(a) !== level(b) || isBefore(a) === isBefore(b)) continue;
          nearest = b;
          distance = apart;
        }
      if (nearest >= 0) join(a, nearest);
    });
  }
}
