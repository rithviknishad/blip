/**
 * Keeps the line to the active mission in step with the user: looks for a way, cuts
 * off what lies behind, and looks again when they have left it. Everything it knows is
 * in memory only, and is gone when the mission is over.
 */
import { metresBetween } from "@/lib/geo";
import type { DevicePosition } from "@/lib/geolocation";
import { findWay, type LngLat } from "@/map/route/findWay";
import {
  lengthOf,
  lineOf,
  lngLat,
  placeOn,
  restOf,
  spotAt,
  type Line,
  type On,
} from "@/map/route/line";
import type { Coordinates } from "@/types/place/place";

/** Farther than this from the line, the user goes another way. */
export const OFF_M = 60;
/** They have to stay off it for this long, or it was only a bad position. */
export const OFF_MS = 10_000;
/** A new way is looked for at most this often. */
export const AGAIN_MS = 15_000;
/** After so many searches that took too long, only a move starts another one. */
const LATE_TRIES = 3;

/** The line as it stands on the map now. */
export interface Drawn {
  /** Where it leads. */
  goal: Coordinates;
  /** Another number for each new line, which then draws itself. */
  id: number;
  /** From the user to a street, along the streets, and from there to the goal. */
  toStreet: LngLat[];
  way: LngLat[];
  fromStreet: LngLat[];
  /** The middle of it, where the distance stands. */
  middle: LngLat;
  /** All of it, in metres. Null for the straight line, whose length is known. */
  metres: number | null;
}

const isSame = (a: Coordinates | null, b: Coordinates | null) =>
  a === b ||
  (!!a && !!b && a.latitude === b.latitude && a.longitude === b.longitude);

export class Guide {
  private readonly show: (drawn: Drawn | null) => void;
  private readonly find: typeof findWay;
  private mapIsReady = false;
  private goal: Coordinates | null = null;
  private user: DevicePosition | null = null;
  /**
   * All of it, from where the user was to the goal, with the bits beside the streets.
   * Or somebody in a field would be off the line all the time. Without a way, it is
   * the straight line.
   */
  private line: Line | null = null;
  private onStreets = false;
  private along = 0;
  private id = 0;
  private search: AbortController | null = null;
  private lookedAt = -Infinity;
  private lateTries = 0;
  private offSince: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(show: (drawn: Drawn | null) => void, find = findWay) {
    this.show = show;
    this.find = find;
  }

  /** The mission leads to another place, or there is none any more. */
  goTo(goal: Coordinates | null) {
    if (isSame(goal, this.goal)) return;
    this.forget();
    this.goal = goal;
    this.look();
  }

  moveTo(user: DevicePosition | null) {
    this.user = user;
    if (!user) this.forget();
    else if (this.line) this.follow();
    else if (!this.search) this.look();
  }

  /**
   * The map knows which ground is unlocked, for the first time or anew. Before that,
   * every search would end with the straight line. A way that is there stays.
   */
  mapChanged() {
    this.mapIsReady = true;
    this.lateTries = 0;
    if (!this.onStreets) this.look();
  }

  stop() {
    this.goal = null;
    this.forget();
  }

  private forget() {
    this.search?.abort();
    this.search = null;
    clearTimeout(this.timer);
    this.offSince = null;
    this.lateTries = 0;
    this.line = null;
    this.onStreets = false;
    this.show(null);
  }

  private look() {
    const { goal, user } = this;
    if (!goal || !user || !this.mapIsReady) return;
    this.search?.abort();
    clearTimeout(this.timer);
    this.offSince = null;
    this.lookedAt = performance.now();
    const search = new AbortController();
    this.search = search;
    // Whatever goes wrong, there is always the straight line.
    void this.find(user, goal, search.signal)
      .catch(() => "none" as const)
      .then((found) => {
        if (search.signal.aborted) return;
        this.search = null;
        const onStreets = typeof found !== "string";
        // The straight line is there already, and is drawn from the user anyway.
        if (onStreets || this.onStreets || !this.line) this.id++;
        this.onStreets = onStreets;
        const between = onStreets ? found : [];
        this.line = lineOf([lngLat(user), ...between, lngLat(goal)]);
        this.along = 0;
        this.lateTries = found === "late" ? this.lateTries + 1 : 0;
        this.follow();
      });
  }

  /** The user has moved, or there is a new line. */
  private follow() {
    const { goal, user, line } = this;
    if (!goal || !user || !line) return;
    const on = placeOn(line, user, this.along);
    this.along = on.along;
    this.show(this.drawn(goal, user, line, on));
    if (this.search) return;

    // A position that is rough by more than that does not say that they left it.
    if (on.away <= Math.max(OFF_M, user.accuracy)) this.offSince = null;
    else this.offSince ??= performance.now();
    const next = this.lookedAt + AGAIN_MS;
    const wentOff =
      this.offSince === null
        ? Infinity
        : Math.max(next, this.offSince + OFF_MS);
    const isLate = this.lateTries > 0 && this.lateTries < LATE_TRIES;
    const due = Math.min(wentOff, isLate ? next : Infinity);
    clearTimeout(this.timer);
    if (due < Infinity)
      this.timer = setTimeout(() => this.look(), due - performance.now());
  }

  private drawn(
    goal: Coordinates,
    user: Coordinates,
    line: Line,
    on: On,
  ): Drawn {
    const [here, there] = [lngLat(user), lngLat(goal)];
    const shown = { goal, id: this.id };
    if (!this.onStreets) {
      const middle = spotAt(
        lineOf([here, there]),
        metresBetween(user, goal) / 2,
      );
      const way = [here, there];
      return {
        ...shown,
        toStreet: [],
        way,
        fromStreet: [],
        middle,
        metres: null,
      };
    }
    const left = lengthOf(line) - on.along;
    const rest = {
      ...shown,
      middle: spotAt(line, on.along + left / 2),
      metres: on.away + left,
    };
    // The first and the last step of the line are beside the streets.
    const [first, last] = [line.points[1]!, line.points.at(-2)!];
    if (on.along >= line.along.at(-2)!)
      return { ...rest, toStreet: [], way: [], fromStreet: [here, there] };
    const isOnWay = on.along > line.along[1]!;
    const way = isOnWay ? restOf(line, on) : line.points.slice(1);
    return {
      ...rest,
      toStreet: [here, isOnWay ? on.at : first],
      way: way.slice(0, -1),
      fromStreet: [last, there],
    };
  }
}
