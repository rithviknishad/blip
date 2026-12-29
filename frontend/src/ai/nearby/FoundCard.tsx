import { missionKindOf } from "@/ai/nearby/kinds";
import { googleUrl } from "@/ai/nearby/links";
import { clearFound, type Found } from "@/ai/nearby/state";
import { missionAt } from "@/ai/side-missions/offers";
import { SpotCard } from "@/ai/side-missions/SpotCard";
import { directionsUrl } from "@/commands";
import { Button, buttonVariants } from "@/components/ui/button";
import { distanceText, endText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import { toastWithUndo } from "@/lib/undoToast";
import { cn } from "@/lib/utils";
import type { World } from "@/world/types";
import i18n from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** A place that was found: what it is, how far, the way there, and what others know of it. */
export function FoundCard({
  place,
  number,
  world,
}: {
  place: Found;
  number: number;
  world: World;
}) {
  const { t } = useTranslation("nearby");
  const [busy, setBusy] = useState(false);
  const { name, about, beside, closes, place_id, category } = place;

  const add = async () => {
    setBusy(true);
    const title = t("go_to", { name }).slice(0, 120);
    const spot = { title, place_id, found: place };
    const batch = await missionAt(spot, missionKindOf(category), "map");
    setBusy(false);
    if (!batch) return;
    clearFound();
    toastWithUndo(i18n.t("director:added_one"), batch.undo);
  };

  return (
    <SpotCard
      icon={<span className="found-pin in-card">{number}</span>}
      title={name}
      sub={
        world.position
          ? t("away", {
              about,
              distance: distanceText(metresBetween(world.position, place)),
            })
          : about
      }
      onClose={clearFound}
      acts={
        <>
          <a
            href={directionsUrl(place)}
            target="_blank"
            rel="noreferrer"
            className={cn(
              buttonVariants({ variant: "primary" }),
              "min-w-0 flex-1 focus-ring",
            )}
          >
            {t("directions")}
          </a>
          <a
            href={googleUrl(place)}
            target="_blank"
            rel="noreferrer"
            className={cn(
              buttonVariants({ variant: "secondary" }),
              "focus-ring",
            )}
          >
            {t("google")}
          </a>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void add()}
          >
            {t("add")}
          </Button>
        </>
      }
    >
      {closes
        ? t("open_until", { time: endText(closes, world.local_now) })
        : t("no_hours")}{" "}
      {beside.length > 0 && t("beside", { names: beside.join(", ") })}
    </SpotCard>
  );
}
