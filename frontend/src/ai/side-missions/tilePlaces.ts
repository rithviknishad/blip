/**
 * Nice places in the map tiles of the unlocked areas. They are on the device or
 * come from my own server anyway, so nobody learns where I am.
 */
import { metresBetween } from "@/lib/geo";
import { detailTile } from "@/map/tiles";
import { readTile, type VectorTile } from "@/map/vectorTile";
import type {
  Coordinates,
  PlaceCategory,
  PlaceSearchResult,
} from "@/types/place/place";

/** The last zoom of the detail. Only there the map has every cafe. */
const ZOOM = 15;
/** Each is some 100 kB when it isn't there yet. The closest ones are enough. */
const MOST_TILES = 25;

/** A place as the tiles have it. */
export interface TilePlace extends PlaceSearchResult {
  /** The value of OpenStreetMap, such as `fast_food`. */
  kind: string;
  /** More about it, such as the cuisines: "indian;seafood". Often empty. */
  detail: string;
}

/** Which kinds to look for. */
interface Wanted {
  /** Null for a kind that is not. */
  categoryOf: (kind: string) => PlaceCategory | null;
  /** Also those without a name, which are an ATM more often than not. */
  unnamed?: boolean;
}

/** What may be a side mission, in the words of the tiles. */
const NICE: Record<string, PlaceCategory> = {
  park: "outdoors",
  garden: "outdoors",
  viewpoint: "outdoors",
  cafe: "food",
  museum: "culture",
  gallery: "culture",
  marketplace: "shop",
};

const SIDE_MISSIONS: Wanted = { categoryOf: (kind) => NICE[kind] ?? null };

const COUNT = 2 ** ZOOM;
const xOf = (longitude: number) => ((longitude + 180) / 360) * COUNT;
const yOf = (latitude: number) =>
  ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2) *
  COUNT;
const longitudeOf = (x: number) => (x / COUNT) * 360 - 180;
const latitudeOf = (y: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / COUNT))) * 180) / Math.PI;

/** The tiles that a circle touches, the closest first. */
function tilesAround({ latitude, longitude }: Coordinates, metres: number) {
  const [x, y] = [xOf(longitude), yOf(latitude)];
  const metresATile =
    (40_075_017 * Math.cos((latitude * Math.PI) / 180)) / COUNT;
  const reach = metres / metresATile;
  const tiles: { x: number; y: number; away: number }[] = [];
  for (let row = Math.floor(y - reach); row <= y + reach; row++)
    for (let column = Math.floor(x - reach); column <= x + reach; column++)
      tiles.push({
        x: column,
        y: row,
        away: Math.hypot(column + 0.5 - x, row + 0.5 - y),
      });
  return tiles.sort((a, b) => a.away - b.away).slice(0, MOST_TILES);
}

const decoder = new TextDecoder();

/** A value of a tile, when it is a text: field 1, its length, and the letters. */
function textOf(value: Uint8Array | undefined) {
  if (value?.[0] !== 10) return "";
  let at = 1;
  while (value[at]! > 127) at++;
  return decoder.decode(value.subarray(at + 1)).trim();
}

function placesIn(
  tile: VectorTile,
  column: number,
  row: number,
  { categoryOf, unnamed = false }: Wanted,
) {
  const places: TilePlace[] = [];
  for (const { name: layer, extent, keys, values, features } of tile) {
    if (decoder.decode(layer) !== "pois") continue;
    const names = keys.map((key) => decoder.decode(key));
    for (const { tags, parts } of features) {
      const read = (key: string) => {
        const at = tags.findIndex(
          (tag, i) => i % 2 === 0 && names[tag] === key,
        );
        return at < 0 ? "" : textOf(values[tags[at + 1]!]);
      };
      const kind = read("kind");
      const category = categoryOf(kind);
      const name = read("name:en") || read("name");
      const [x = -1, y = -1] = parts[0] ?? [];
      // What lies over the edge is in the next tile too.
      const inside = x >= 0 && y >= 0 && x < extent && y < extent;
      if (!category || !inside || !(name || unnamed)) continue;
      const latitude = latitudeOf(row + y / extent);
      const longitude = longitudeOf(column + x / extent);
      places.push({
        name: name.slice(0, 120),
        address: "",
        latitude,
        longitude,
        category,
        osm_id: `tile/${latitude.toFixed(5)},${longitude.toFixed(5)}`,
        kind,
        detail: read("kind_detail"),
      });
    }
  }
  return places;
}

/** The closest first. None where the ground is locked, or without a map. */
export async function tilePlaces(
  point: Coordinates,
  metres: number,
  signal?: AbortSignal,
  wanted: Wanted = SIDE_MISSIONS,
): Promise<TilePlace[]> {
  const found = await Promise.all(
    tilesAround(point, metres).map(async ({ x, y }) => {
      try {
        const tile = await detailTile(ZOOM, x, y, signal);
        return tile.byteLength ? placesIn(readTile(tile), x, y, wanted) : [];
      } catch {
        return []; // Without a network, only what is kept on the device.
      }
    }),
  );
  const away = (place: Coordinates) => metresBetween(point, place);
  return found
    .flat()
    .filter((place) => away(place) <= metres)
    .sort((a, b) => away(a) - away(b));
}
