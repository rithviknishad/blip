/**
 * Side missions: something nice nearby for the time there is. They are only
 * offers. `accept` is the one place that makes a mission of one, and it runs
 * only from a tap.
 */
import {
  findCandidates,
  savedCandidates,
  type Candidate,
} from "@/ai/side-missions/candidates";
import {
  plusMinutes,
  timeSaid,
  type FreeTime,
} from "@/ai/side-missions/freeTime";
import {
  frameAtom,
  memoryAtom,
  offerId,
  openOfferAtom,
  remember,
  type Offer,
} from "@/ai/side-missions/memory";
import { buildSnapshot } from "@/ai/snapshot";
import { hiddenKindsAtom } from "@/atoms/hud";
import { mapCentreAtom } from "@/atoms/map";
import { dispatchBatch, type BatchResult, type Command } from "@/commands";
import { commandErrorText } from "@/lib/commandErrors";
import { distanceText, roughDistance } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import { toastWithUndo } from "@/lib/undoToast";
import { mapAtom } from "@/map/mapAtom";
import type { SuggestCandidate } from "@/types/ai/ai";
import aiApi from "@/types/ai/aiApi";
import type { EventSource } from "@/types/event/event";
import type { MissionKind } from "@/types/mission/mission";
import type { Coordinates } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { queryClient } from "@/Utils/request/queryClient";
import type { World } from "@/world/types";
import i18n from "i18next";
import { getDefaultStore } from "jotai";
import { z } from "zod";

const MOST_OFFERS = 3;
const MOST_LETTERS = 120;
/** Well under the time that a request may take. */
const AI_MS = 6_000;
const HIDDEN_MINUTES = 30 * 24 * 60;
/** Farther out, the middle of the map says nothing about where I might go. */
const CLOSE_ZOOM = 11;

const store = getDefaultStore();

/** Where to look: around me, or else around what the map shows close up. */
export function pointFor(world: World): Coordinates | null {
  if (world.position) return world.position;
  const zoom = store.get(mapAtom)?.getZoom() ?? 0;
  return zoom >= CLOSE_ZOOM ? store.get(mapCentreAtom) : null;
}

function offerOf(
  { place_id, found, closes }: Candidate,
  { until }: FreeTime,
  { title, reason }: { title: string; reason: string },
): Offer {
  const ends = closes !== null && closes < until ? closes : until;
  return { title, reason, place_id, found, until: ends };
}

/** Without the AI: my three nearest open places, with a plain reason. */
const plainOffers = (saved: readonly Candidate[], time: FreeTime): Offer[] =>
  saved.slice(0, MOST_OFFERS).map((candidate) =>
    offerOf(candidate, time, {
      title: i18n
        .t("suggest:plain_title", { name: candidate.found.name })
        .slice(0, MOST_LETTERS),
      reason: i18n.t("suggest:plain_reason"),
    }),
  );

const AnswerSchema = z.object({
  suggestions: z.array(
    z.object({
      ref: z.string(),
      title: z.string().trim().min(1).max(MOST_LETTERS),
      reason: z.string().trim().min(1),
    }),
  ),
});

const words = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");

/**
 * The offers of an answer, each about a candidate that the app found itself. The
 * server has checked this, and the app doesn't trust it: whatever is about
 * another place, or doesn't name its own, is dropped.
 */
export function checkSuggestions(
  answer: unknown,
  candidates: ReadonlyMap<string, Candidate>,
  time: FreeTime,
): Offer[] | null {
  const checked = AnswerSchema.safeParse(answer);
  if (!checked.success) return null;
  const left = new Map(candidates);
  return checked.data.suggestions
    .flatMap((suggestion) => {
      const candidate = left.get(suggestion.ref);
      if (!candidate) return [];
      const name = ` ${words(candidate.found.name)} `;
      if (!` ${words(suggestion.title)} `.includes(name)) return [];
      left.delete(suggestion.ref);
      return [offerOf(candidate, time, suggestion)];
    })
    .slice(0, MOST_OFFERS);
}

/** What the AI sees of a candidate: no position, and no ID that would tell it. */
const shown = (
  { found, metres, closes }: Candidate,
  ref: string,
  isMeasured: boolean,
): SuggestCandidate => ({
  ref,
  name: found.name,
  category: found.category,
  distance: isMeasured ? roughDistance(metres) : null,
  open_until: closes,
});

/** Null after any failure, a timeout included. */
async function askAi(
  world: World,
  time: FreeTime,
  candidates: readonly Candidate[],
  signal: AbortSignal,
) {
  const byRef = new Map(
    candidates.map((candidate, index) => [`c${index + 1}`, candidate]),
  );
  try {
    const answer = await query(aiApi.suggest, {
      body: {
        snapshot: buildSnapshot(world),
        free_minutes: time.minutes,
        candidates: [...byRef].map(([ref, candidate]) =>
          shown(candidate, ref, world.position !== null),
        ),
      },
    })({ signal: AbortSignal.any([signal, AbortSignal.timeout(AI_MS)]) });
    return checkSuggestions(answer, byRef, time);
  } catch {
    return null;
  }
}

interface Search {
  world: World;
  time: FreeTime;
  /** False when it is off: then only my own places, and nobody is asked. */
  ai: boolean;
  signal?: AbortSignal;
}

/**
 * At most three offers. Shows and saves nothing. When the AI fails or finds
 * nothing worth it, `fallback` says whether the plain ones stand in.
 */
export async function findOffers(
  { world, time, ai, signal = new AbortController().signal }: Search,
  { fallback }: { fallback: boolean },
): Promise<Offer[]> {
  const point = pointFor(world);
  if (!point) return [];
  const events = queryClient.getQueryData(queries.events().queryKey) ?? [];
  const { hidden } = store.get(memoryAtom);
  const still = hidden.filter(({ until }) => until > world.local_now);
  const input = { world, events, hidden: still, point, time };
  const plain = () => plainOffers(savedCandidates(input), time);
  if (!ai) return plain();
  const candidates = await findCandidates(input, signal);
  if (candidates.length === 0 || signal.aborted) return [];
  const offers = await askAi(world, time, candidates, signal);
  if (offers?.length || !fallback || signal.aborted) return offers ?? [];
  return plain();
}

/** For a request. `said` is how many minutes they said, or 0 for "some time". */
export async function offersFor(
  said: number,
  { world, ai, signal }: Omit<Search, "time">,
): Promise<Offer[]> {
  const time = timeSaid(world, said);
  if (!time) return [];
  return findOffers({ world, time, ai, signal }, { fallback: true });
}

const metresTo = ({ position }: World, { found }: Offer) =>
  position ? metresBetween(position, found) : null;

/** One short sentence, to read or to hear. */
export function lineFor(offers: readonly Offer[], world: World): string {
  if (offers.length === 0)
    return i18n.t(pointFor(world) ? "suggest:none" : "suggest:no_position");
  const count = offers.length;
  const [closest] = offers
    .map((offer) => ({ offer, metres: metresTo(world, offer) ?? 0 }))
    .sort((a, b) => a.metres - b.metres);
  const { name } = closest!.offer.found;
  return world.position
    ? i18n.t("suggest:found", {
        count,
        name,
        distance: distanceText(closest!.metres),
      })
    : i18n.t("suggest:found_somewhere", { count, name });
}

/**
 * Puts them on the map as "?", in place of older ones. `by` is who began: an
 * answer also frames them, with what is close of `also`, and Blip by itself
 * never moves the map.
 */
export function showOffers(
  offers: readonly Offer[],
  world: World,
  { by, also = [] }: { by: "me" | "blip"; also?: readonly Coordinates[] },
) {
  const now = world.local_now;
  store.set(openOfferAtom, null);
  remember(({ noticed }) => ({
    offers: [...offers],
    offered_at: now,
    ...(by === "blip" && {
      noticed: [
        ...noticed.filter((at) => at.slice(0, 10) === now.slice(0, 10)),
        now,
      ],
    }),
  }));
  if (by === "blip") return;
  const spots = offers.map(({ found }) => found);
  const { position } = world;
  if (!position) return store.set(frameAtom, spots);
  // One that is far away would push the offers into one heap.
  const away = (spot: Coordinates) => metresBetween(position, spot);
  const farthest = Math.max(...spots.map(away));
  const close = also.filter((spot) => away(spot) <= 2 * farthest);
  store.set(frameAtom, [position, ...close, ...spots]);
}

const drop = (offer: Offer) => {
  store.set(openOfferAtom, null);
  remember(({ offers }) => ({
    offers: offers.filter((other) => offerId(other) !== offerId(offer)),
  }));
};

/** Not now: this place is not offered again for 30 days, on this device. */
export function decline(offer: Offer, world: World) {
  const { name, latitude, longitude } = offer.found;
  const until = plusMinutes(world.local_now, HIDDEN_MINUTES);
  drop(offer);
  remember(({ hidden }) => ({
    hidden: [
      ...hidden.filter((place) => place.until > world.local_now),
      { name, latitude, longitude, until },
    ],
  }));
}

/** The place is new to me: it is saved first, and its ref stands for its ID. */
const NEW_PLACE = "new-1";

/**
 * A mission at a place that was found, with the place when it is new. Null when it
 * failed, and then a notice has said so.
 */
export async function missionAt(
  { title, place_id, found }: Pick<Offer, "title" | "place_id" | "found">,
  kind: MissionKind,
  source: EventSource,
): Promise<BatchResult | null> {
  const { name, category, osm_id } = found;
  const commands: Command[] = [
    {
      name: "create_mission",
      args: { title, kind, place_id: place_id ?? NEW_PLACE },
    },
  ];
  if (place_id === null) {
    // `save_place` takes a result of a search by its ID, and finds it here.
    queryClient.setQueryData(["place-search", "side-mission", osm_id], [found]);
    commands.unshift({
      name: "save_place",
      args: { ref: NEW_PLACE, name, category, search_result_id: osm_id },
    });
  }
  const batch = await dispatchBatch(commands, { source });
  if (!batch.ok) {
    const failed = batch.results.find(
      (result) => !result.ok && result.error.code !== "not_run",
    );
    const text =
      failed && !failed.ok
        ? commandErrorText(failed.error)
        : i18n.t("director:failed");
    toastWithUndo(text, batch.undo, "failed");
    return null;
  }
  // Its kind may be hidden, and it would be gone from the map.
  store.set(
    hiddenKindsAtom,
    store.get(hiddenKindsAtom).filter((hidden) => hidden !== kind),
  );
  return batch;
}

/**
 * Add: only now it becomes a mission. Undo makes it an offer again. False when it
 * failed, and then it stays an offer.
 */
export async function accept(offer: Offer): Promise<boolean> {
  const batch = await missionAt(offer, "exploration", "suggestion");
  if (!batch) return false;
  drop(offer);
  const { undo } = batch;
  toastWithUndo(
    i18n.t("director:added_one"),
    undo &&
      (async () => {
        const result = await undo();
        if (result.ok)
          remember(({ offers }) => ({
            offers: [
              ...offers.filter((other) => offerId(other) !== offerId(offer)),
              offer,
            ],
          }));
        return result;
      }),
  );
  return true;
}
