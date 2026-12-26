/**
 * The one line for the offline case, as finished text in the user's language.
 */
import { plainNext } from "@/ai/plainNext";
import { whenText } from "@/lib/format";
import type { World } from "@/world/types";
import i18n from "i18next";

export function plainLine(world: World): string {
  const next = plainNext(world);
  if (!next) return i18n.t("director:brief_none");
  const { title } = next;
  const { status, starts_at } = next.derived;
  if (status === "upcoming" && starts_at)
    return i18n.t("hud:offline_plain_next", {
      title,
      time: whenText(starts_at, world.local_now),
    });
  return i18n.t(status === "overdue" ? "hud:plain_overdue" : "hud:plain_now", {
    title,
  });
}
