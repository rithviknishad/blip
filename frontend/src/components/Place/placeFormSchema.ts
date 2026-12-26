import type { CommandInput } from "@/commands";
import {
  openingRuleSchema,
  placeFields,
  positionSchema,
  type Position,
} from "@/commands/schemas";
import type { PlaceRead } from "@/types/place/place";
import { z } from "zod";

const splitNames = (text: string) => [
  ...new Set(
    text
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean),
  ),
];

/** The command's own rules, with the aliases typed as one line of text. */
export const placeFormSchema = z.object({
  name: placeFields.name,
  position: positionSchema.nullable().refine((position) => position !== null, {
    error: "place:validation.position_required",
  }),
  category: placeFields.category,
  aliases: z.string().transform(splitNames).pipe(placeFields.aliases),
  arrival_radius_m: placeFields.arrival_radius_m,
  opening_rules: z.array(openingRuleSchema),
  notes: placeFields.notes,
});

export type PlaceFormInput = z.input<typeof placeFormSchema>;
export type PlaceFormOutput = z.output<typeof placeFormSchema>;

const positionOf = ({ latitude, longitude, source }: PlaceRead): Position => ({
  latitude,
  longitude,
  source,
});

export function placeFormValues(place?: PlaceRead): PlaceFormInput {
  return {
    name: place?.name ?? "",
    position: place ? positionOf(place) : null,
    category: place?.category ?? "other",
    aliases: place?.aliases.join(", ") ?? "",
    arrival_radius_m: place?.arrival_radius_m ?? 100,
    opening_rules: place?.opening_rules ?? [],
    notes: place?.notes ?? "",
  };
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * What the form asks the dispatcher to do. For a saved place that is only what
 * changed, or null when nothing did.
 */
export function savePlaceArgs(
  { position, ...fields }: PlaceFormOutput,
  place?: PlaceRead,
): CommandInput<"save_place"> | null {
  if (!place) return { ...fields, position: position ?? undefined };

  const changed = Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => {
      const old = place[key as keyof typeof fields];
      // An old alias may hold a comma. The untouched text must not split it.
      if (key === "aliases")
        return !same(value, splitNames(place.aliases.join(", ")));
      return !same(value, old);
    }),
  );
  const moved = position && !same(position, positionOf(place));
  if (Object.keys(changed).length === 0 && !moved) return null;
  return {
    ...changed,
    ...(moved && { position }),
    name: fields.name,
    place_id: place.id,
  };
}
