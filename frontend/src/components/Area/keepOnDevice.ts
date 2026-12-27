import { wanted } from "@/components/Area/auto/memory";
import { sizeText } from "@/components/Area/size";
import { bring, sizeOf } from "@/components/Area/useKeptAreas";
import type { AreaRead } from "@/types/area/area";
import i18n from "i18next";
import { toast } from "sonner";

/** After a tap: fetches an area to this device, and says how it went. */
export async function keepOnDevice(areas: readonly AreaRead[], name: string) {
  wanted(areas.map(({ cell }) => cell));
  const how = await bring(areas);
  if (how === "kept") toast(i18n.t("area:kept", { name }));
  else if (how === "failed") toast.error(i18n.t("area:keep_failed", { name }));
  else {
    const size = sizeText(sizeOf(areas));
    toast.error(i18n.t("area:no_room", { name, size }));
  }
}
