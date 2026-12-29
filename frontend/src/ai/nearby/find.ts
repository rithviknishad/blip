/**
 * The closest places of a kind, such as restaurants or pharmacies. The AI says which
 * kind, in the words of OpenStreetMap, and the app looks in the map that it has. So
 * nobody learns where I am, and the AI never learns what was found. ADR 0031.
 */
import { aboutOf, categoryOf, kindText } from "@/ai/nearby/kinds";
import type { Found } from "@/ai/nearby/state";
import { isSamePlace } from "@/ai/side-missions/candidates";
import { closingAfter } from "@/ai/side-missions/hours";
import { pointFor } from "@/ai/side-missions/offers";
import { tilePlaces, type TilePlace } from "@/ai/side-missions/tilePlaces";
import type { NearbyAsk } from "@/ai/types";
import { isLatin } from "@/components/Voice/heard";
import { distanceText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import { isUnlocked } from "@/map/tiles";
import type { World } from "@/world/types";
import i18n from "i18next";

/** A walk of a quarter of an hour, and then as far as the map is read at once. */
const REACHES = [1_000, 3_000];
const FARTHEST = Math.max(...REACHES);
/** With so many it looks no farther. */
const ENOUGH = 3;
const MOST = 5;
/**
 * Closer to each other than this, two are the same spot: a food court, or the two sides
 * of a street. Five pins on one house are one pin, and no choice. Farther away the map
 * shows more ground, and so a spot is larger.
 */
const SPOT_METRES = 60;
const SPOT_SHARE = 1 / 6;
const MOST_BESIDE = 3;

export interface Search {
  places: Found[];
  /** False when nothing had the word they asked for, and these are the others. */
  fits: boolean;
  /** Why there is nothing: nowhere to look, or locked ground. */
  problem: "no_position" | "locked" | null;
}

const words = (text: string) =>
  text.normalize("NFKD").toLowerCase().replace(/_/g, " ");

function fromMap({ detail, kind, ...place }: TilePlace): Found {
  // Nothing on the screen is in another script (ADR 0018).
  const unnamed = !place.name || !isLatin(place.name);
  return {
    ...place,
    name: unnamed ? kindText(kind) : place.name,
    kind,
    about: aboutOf(kind, detail),
    beside: [],
    unnamed,
    place_id: null,
    closes: null,
  };
}

/** My own places to eat. Those with hours only while they are open. */
function mine(world: World): Found[] {
  return world.places.flatMap((place) => {
    if (place.category !== "food") return [];
    const { id, name, latitude, longitude, category, opening_rules } = place;
    const closes = closingAfter(opening_rules, world.local_now);
    if (opening_rules.length > 0 && closes === null) return [];
    const about = i18n.t("nearby:mine");
    return [
      {
        ...{ name, latitude, longitude, category, closes, about },
        ...{ address: "", osm_id: id, place_id: id, kind: "", unnamed: false },
        beside: [],
      },
    ];
  });
}

/** The closest of each spot, with the names of what else is there. */
function spread(places: readonly Found[], away: (place: Found) => number) {
  const picked: Found[] = [];
  for (const place of [...places].sort((a, b) => away(a) - away(b))) {
    const spot = Math.max(SPOT_METRES, away(place) * SPOT_SHARE);
    const next = picked.find((other) => metresBetween(other, place) < spot);
    if (!next) picked.push({ ...place, beside: [] });
    else if (!place.unnamed && next.beside.length < MOST_BESIDE)
      next.beside.push(place.name);
  }
  return picked.slice(0, MOST);
}

export async function findNearby(
  { kinds, words: said }: NearbyAsk,
  world: World,
  signal?: AbortSignal,
): Promise<Search> {
  const nothing = { places: [], fits: true };
  const point = pointFor(world);
  if (!point) return { ...nothing, problem: "no_position" };

  const wanted = new Set(kinds);
  const own = wanted.has("restaurant") ? mine(world) : [];
  const looked = said.map(words);
  const hasWord = (place: TilePlace | Found, detail = "") => {
    const text = words(`${place.name} ${detail}`);
    return looked.length === 0 || looked.some((word) => text.includes(word));
  };
  const away = (place: Found) => metresBetween(point, place);
  let all: Found[] = [];
  let fitting: Found[] = [];
  for (const reach of REACHES) {
    const inTiles = await tilePlaces(point, reach, signal, {
      categoryOf: (kind) => (wanted.has(kind) ? categoryOf(kind) : null),
      unnamed: true,
    });
    const ownHere = own.filter((place) => away(place) <= reach);
    const known = [...ownHere];
    all = [...ownHere];
    fitting = ownHere.filter((place) => hasWord(place));
    for (const place of inTiles) {
      const found = fromMap(place);
      // It can be there twice, as a point and as a house, and as one of mine.
      if (!found.unnamed && known.some((other) => isSamePlace(found, other)))
        continue;
      known.push(found);
      all.push(found);
      if (hasWord(place, place.detail)) fitting.push(found);
    }
    if (spread(fitting, away).length >= ENOUGH) break;
  }
  const fits = fitting.length > 0 || looked.length === 0;
  const places = spread(fits ? fitting : all, away);
  const locked = places.length === 0 && !isUnlocked(point);
  return { places, fits, problem: locked ? "locked" : null };
}

/** One short sentence, to read or to hear. It says only what the map knows. */
export function lineOf(
  { places, fits, problem }: Search,
  what: string,
  { position }: World,
): string {
  if (problem === "no_position") return i18n.t("suggest:no_position");
  if (problem === "locked") return i18n.t("nearby:locked");
  const [closest] = places;
  if (!closest)
    return i18n.t("nearby:none", { what, distance: `${FARTHEST / 1000} km` });
  const { name, unnamed } = closest;
  const count = places.length;
  if (!position)
    return i18n.t(fits ? "nearby:here" : "nearby:here_others", { what, name });
  const distance = distanceText(metresBetween(position, closest));
  if (!fits) return i18n.t("nearby:others", { what, name, distance });
  return i18n.t(unnamed ? "nearby:found_unnamed" : "nearby:found", {
    count,
    what,
    name,
    distance,
  });
}
