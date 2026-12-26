/**
 * The one line for the offline case, as a translation key and its values. The
 * caller translates it. `time` is a key for "now" and "overdue", else plain text.
 */
import { plainNext } from "@/ai/plainNext";
import { whenText } from "@/lib/format";
import type { World } from "@/world/types";

export function plainLine(world: World): {
  key: "hud:offline_plain_next" | "director:brief_none";
  values: Record<string, string>;
} {
  const next = plainNext(world);
  if (!next) return { key: "director:brief_none", values: {} };
  const { status, starts_at } = next.derived;
  const time =
    status === "upcoming" && starts_at
      ? whenText(starts_at, world.local_now)
      : status === "overdue"
        ? "hud:overdue"
        : "hud:now";
  return {
    key: "hud:offline_plain_next",
    values: { title: next.title, time },
  };
}
