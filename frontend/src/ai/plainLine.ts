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
  const { status, starts_at } = next.derived;
  const time =
    status === "upcoming" && starts_at
      ? whenText(starts_at, world.local_now)
      : status === "overdue"
        ? i18n.t("hud:overdue")
        : i18n.t("hud:now");
  return i18n.t("hud:offline_plain_next", { title: next.title, time });
}
