/** Finds the quickest way through a network. */
import type { By, Network } from "@/map/route/network";
import { TOP_SPEED } from "@/map/route/streets";
import type { Spot } from "@/map/route/units";

/** A street farther away than this is not where the user is, or wants to go. Metres. */
const FAR_M = 300;
/**
 * How much farther than the nearest street of all it may be. The nearest one is often
 * a scrap that leads nowhere. But when the streets around are across a river, then
 * the way over it is still missing.
 */
const DETOUR_M = 150;
/** Two points of a way that are this close would only make a crack in the line. */
const CRACK_M = 2;

/** The places that each place leads to, one after the other. */
interface Exits {
  /** Where those of a place start. The next place's start is their end. */
  starts: Int32Array;
  to: Int32Array;
  cost: Float64Array;
}

function exitsOf({ x, from, to, cost, oneWay }: Network): Exits {
  const starts = new Int32Array(x.length + 1);
  for (let i = 0; i < from.length; i++) {
    starts[from[i]! + 1]!++;
    if (!oneWay[i]) starts[to[i]! + 1]!++;
  }
  for (let i = 0; i < x.length; i++) starts[i + 1]! += starts[i]!;
  const filled = starts.slice();
  const exits: Exits = {
    starts,
    to: new Int32Array(starts[x.length]!),
    cost: new Float64Array(starts[x.length]!),
  };
  const add = (a: number, b: number, edge: number) => {
    const at = filled[a]!++;
    exits.to[at] = b;
    exits.cost[at] = cost[edge]!;
  };
  for (let i = 0; i < from.length; i++) {
    add(from[i]!, to[i]!, i);
    if (!oneWay[i]) add(to[i]!, from[i]!, i);
  }
  return exits;
}

/**
 * Splits the network into the parts in which every place reaches every other. Gives
 * each place the number of its part. Tarjan's way to do it, without calls inside of
 * calls, because a street network is deeper than what a browser allows.
 */
function partsOf({ starts, to }: Exits) {
  const count = starts.length - 1;
  /** In which order places were found, from 1 on. */
  const found = new Int32Array(count);
  /** The earliest place that is still open and can be reached from here. */
  const reach = new Int32Array(count);
  const next = starts.slice(0, count);
  const part = new Int32Array(count).fill(-1);
  const open = new Int32Array(count);
  const path = new Int32Array(count);
  let [opened, order] = [0, 0];
  for (let root = 0; root < count; root++) {
    if (found[root]) continue;
    let depth = 0;
    path[0] = root;
    while (depth >= 0) {
      const at = path[depth]!;
      if (!found[at]) {
        found[at] = reach[at] = ++order;
        open[opened++] = at;
      }
      if (next[at]! < starts[at + 1]!) {
        const there = to[next[at]!++]!;
        if (!found[there]) path[++depth] = there;
        else if (part[there]! < 0)
          reach[at] = Math.min(reach[at]!, found[there]!);
        continue;
      }
      // Everything from here is known. Is this where its part was entered?
      if (reach[at] === found[at])
        while (part[at]! < 0) part[open[--opened]!] = at;
      depth--;
      if (depth >= 0) {
        const back = path[depth]!;
        reach[back] = Math.min(reach[back]!, reach[at]!);
      }
    }
  }
  return part;
}

/** Where someone gets on a street. */
interface Access {
  edge: number;
  /** From 0 at the start of the edge to 1 at its end. */
  share: number;
  at: Spot;
}

/** How far along an edge the nearest spot to another one is. */
function shareOf({ x, y, from, to }: Network, edge: number, [px, py]: Spot) {
  const ax = x[from[edge]!]!;
  const ay = y[from[edge]!]!;
  const dx = x[to[edge]!]! - ax;
  const dy = y[to[edge]!]! - ay;
  const square = dx * dx + dy * dy;
  const along = square ? ((px - ax) * dx + (py - ay) * dy) / square : 0;
  return Math.min(1, Math.max(0, along));
}

/** A spot between the ends of an edge. */
function spotOn(
  { x, y, from, to }: Network,
  edge: number,
  share: number,
): Spot {
  const [a, b] = [from[edge]!, to[edge]!];
  return [x[a]! + share * (x[b]! - x[a]!), y[a]! + share * (y[b]! - y[a]!)];
}

/** The nearest street to a spot, in each part of the network. */
function nearestStreets(network: Network, parts: Int32Array, spot: Spot) {
  const { x, y, from, to, ferry } = network;
  const [px, py] = spot;
  const away = new Float64Array(parts.length).fill(Infinity);
  const edges = new Int32Array(parts.length);
  let nearest = Infinity;
  for (let edge = 0; edge < from.length; edge++) {
    if (ferry[edge]) continue;
    const a = from[edge]!;
    const b = to[edge]!;
    const share = shareOf(network, edge, spot);
    const found = Math.hypot(
      x[a]! + share * (x[b]! - x[a]!) - px,
      y[a]! + share * (y[b]! - y[a]!) - py,
    );
    nearest = Math.min(nearest, found);
    const part = parts[a]!;
    // A street between two parts can be left, but there is no way back.
    if (part !== parts[b] || found >= away[part]!) continue;
    away[part] = found;
    edges[part] = edge;
  }
  return { away, edges, nearest };
}

/** Where to get on and off, in one part of the network, or null. */
function accessOf(
  network: Network,
  parts: Int32Array,
  [start, goal]: readonly [Spot, Spot],
  unitsPerMetre: number,
): [Access, Access] | null {
  const first = nearestStreets(network, parts, start);
  const last = nearestStreets(network, parts, goal);
  const [far, detour] = [FAR_M * unitsPerMetre, DETOUR_M * unitsPerMetre];
  const firstLimit = Math.min(far, first.nearest + detour);
  const lastLimit = Math.min(far, last.nearest + detour);
  let [best, least] = [-1, Infinity];
  for (let part = 0; part < parts.length; part++) {
    const [a, b] = [first.away[part]!, last.away[part]!];
    if (a > firstLimit || b > lastLimit || a + b >= least) continue;
    [best, least] = [part, a + b];
  }
  if (best < 0) return null;
  const on = (edge: number, spot: Spot): Access => {
    const share = shareOf(network, edge, spot);
    return { edge, share, at: spotOn(network, edge, share) };
  };
  return [on(first.edges[best]!, start), on(last.edges[best]!, goal)];
}

/** A binary heap: the place with the least cost comes out first. */
class Heap {
  private readonly keys: Float64Array;
  private readonly places: Int32Array;
  length = 0;

  constructor(most: number) {
    this.keys = new Float64Array(most);
    this.places = new Int32Array(most);
  }

  push(key: number, place: number) {
    const { keys, places } = this;
    let at = this.length++;
    while (at > 0) {
      const above = (at - 1) >> 1;
      if (keys[above]! <= key) break;
      keys[at] = keys[above]!;
      places[at] = places[above]!;
      at = above;
    }
    keys[at] = key;
    places[at] = place;
  }

  pop() {
    const { keys, places } = this;
    const top = places[0]!;
    const last = --this.length;
    const [key, place] = [keys[last]!, places[last]!];
    let at = 0;
    for (;;) {
      let below = 2 * at + 1;
      if (below >= last) break;
      if (below + 1 < last && keys[below + 1]! < keys[below]!) below++;
      if (keys[below]! >= key) break;
      keys[at] = keys[below]!;
      places[at] = places[below]!;
      at = below;
    }
    keys[at] = key;
    places[at] = place;
    return top;
  }
}

/**
 * The quickest way between two spots, as the spots along it, or null. It starts and
 * ends on a street, near what was asked for.
 */
export function findPath(
  network: Network,
  start: Spot,
  goal: Spot,
  { by, unitsPerMetre }: { by: By; unitsPerMetre: number },
): Spot[] | null {
  const { x, y, from, to, cost, oneWay } = network;
  const exits = exitsOf(network);
  const access = accessOf(
    network,
    partsOf(exits),
    [start, goal],
    unitsPerMetre,
  );
  if (!access) return null;
  const [first, last] = access;

  // Two more places than the network has: the start, and the goal.
  const count = x.length;
  const [START, GOAL] = [count, count + 1];
  const known = new Float64Array(count + 2).fill(Infinity);
  const before = new Int32Array(count + 2).fill(-1);
  const done = new Uint8Array(count + 2);
  const heap = new Heap(exits.to.length + 5);
  const top = by === "car" ? TOP_SPEED : 1;
  const [goalX, goalY] = last.at;
  const reach = (place: number, time: number, back: number) => {
    if (time >= known[place]!) return;
    known[place] = time;
    before[place] = back;
    const left =
      place === GOAL ? 0 : Math.hypot(x[place]! - goalX, y[place]! - goalY);
    heap.push(time + left / top, place);
  };

  known[START] = 0;
  const whole = cost[first.edge]!;
  reach(to[first.edge]!, (1 - first.share) * whole, START);
  // Right at a corner, a one-way street is not the only one to take.
  if (!oneWay[first.edge] || first.share === 0)
    reach(from[first.edge]!, first.share * whole, START);
  if (first.edge === last.edge) {
    const ahead = last.share - first.share;
    if (ahead >= 0 || !oneWay[first.edge])
      reach(GOAL, Math.abs(ahead) * whole, START);
  }
  while (heap.length) {
    const at = heap.pop();
    if (at === GOAL) break;
    if (done[at]) continue;
    done[at] = 1;
    const time = known[at]!;
    for (let i = exits.starts[at]!; i < exits.starts[at + 1]!; i++)
      reach(exits.to[i]!, time + exits.cost[i]!, at);
    if (at === from[last.edge])
      reach(GOAL, time + last.share * cost[last.edge]!, at);
    if (at === to[last.edge] && (!oneWay[last.edge] || last.share === 1))
      reach(GOAL, time + (1 - last.share) * cost[last.edge]!, at);
  }
  if (known[GOAL] === Infinity) return null;

  const path: Spot[] = [last.at];
  for (let at = before[GOAL]!; at !== START; at = before[at]!)
    path.push([x[at]!, y[at]!]);
  path.push(first.at);
  return withoutCracks(path.reverse(), CRACK_M * unitsPerMetre);
}

/** Where streets are joined, points lie almost on top of each other. */
function withoutCracks(path: readonly Spot[], least: number) {
  const kept = [path[0]!];
  const last = path.at(-1)!;
  const isFar = ([x, y]: Spot, [toX, toY]: Spot) =>
    Math.hypot(x - toX, y - toY) >= least;
  for (const spot of path.slice(1, -1))
    if (isFar(spot, kept.at(-1)!) && isFar(spot, last)) kept.push(spot);
  return [...kept, last];
}
