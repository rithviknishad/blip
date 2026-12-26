/**
 * Asks for a yes to a whole plan, on a card that shows what it does to the day.
 * `ReplanCard.tsx` draws it. Packet 2C.
 */
import { countChanged, effectsOf, type Effect } from "@/ai/replan/effects";
import { isReplan, TIME_FIELDS } from "@/ai/replan/replan";
import { askInDialog } from "@/atoms/confirm";
import type { Confirm, ValidCommand } from "@/commands";
import { subscribeSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import { atom, getDefaultStore } from "jotai";

export interface OpenPlan {
  effects: Effect[];
  answer: (yes: boolean) => void;
}

/** The plan that waits for an answer. */
export const planAtom = atom<OpenPlan | null>(null);

/** A question belongs to the session in which it was asked. */
subscribeSession(() => getDefaultStore().get(planAtom)?.answer(false));

/** Whether the card shows everything that a yes to this command changes. */
function isShown(
  { name, args }: ValidCommand,
  effects: Effect[],
  world: World,
) {
  if (name === "set_days") return true;
  if (name !== "update_mission") return false;
  const { mission_id, place_id, ...given } = args;
  const mission = world.missions.find(({ id }) => id === mission_id);
  if (!mission) return false;
  const fields = place_id === undefined ? given : { ...given, place: place_id };
  const changed = Object.entries(fields)
    .filter(
      ([field, value]) =>
        JSON.stringify(value) !==
        JSON.stringify(mission[field as keyof typeof mission]),
    )
    .map(([field]) => field);
  return (
    changed.every((field) => TIME_FIELDS.some((time) => time === field)) &&
    (changed.length === 0 ||
      effects.some((effect) => effect.mission_id === mission_id))
  );
}

/**
 * Shows a new plan on the card, and resolves with the answer. Anything else
 * goes to the app's own dialog, which names every change field by field. So
 * does a plan that also holds something the card has no words for, such as a
 * delete or a new title: nobody says yes to what they were not shown.
 */
export function confirmPlan(world: World): Confirm {
  return (request) => {
    const store = getDefaultStore();
    // A second question answers the first with no.
    store.get(planAtom)?.answer(false);
    const { commands } = request;
    const effects = effectsOf(commands, world);
    if (
      !isReplan(commands) ||
      countChanged(effects) < 2 ||
      !commands.every((command) => isShown(command, effects, world))
    )
      return askInDialog(request);
    return new Promise((resolve) => {
      store.set(planAtom, {
        effects,
        answer: (yes) => {
          store.set(planAtom, null);
          resolve(yes);
        },
      });
    });
  };
}
