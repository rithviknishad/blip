import { openOfferAtom, type Offer } from "@/ai/side-missions/memory";
import { accept, decline } from "@/ai/side-missions/offers";
import { say } from "@/ai/side-missions/say";
import { SpotCard } from "@/ai/side-missions/SpotCard";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { Button } from "@/components/ui/button";
import { distanceText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import type { World } from "@/world/types";
import { useSetAtom } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

/** One offer: what, why, how far, and yes or no. */
export function OfferCard({ offer, world }: { offer: Offer; world: World }) {
  const { t } = useTranslation("suggest");
  const setOpen = useSetAtom(openOfferAtom);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => setOpen(null), [setOpen]);

  const add = async () => {
    setBusy(true);
    // "3 side missions nearby" is not true any more.
    if (await accept(offer)) say(null);
    setBusy(false);
  };
  const refuse = () => {
    decline(offer, world);
    say(null);
  };

  return (
    <SpotCard
      icon={<MissionIcon kind="suggestion" className="size-9.5 flex-none" />}
      title={offer.title}
      sub={
        world.position &&
        t("away", {
          distance: distanceText(metresBetween(world.position, offer.found)),
        })
      }
      onClose={close}
      acts={
        <>
          <Button
            variant="primary"
            className="min-w-0 flex-1"
            disabled={busy}
            onClick={() => void add()}
          >
            {t("add")}
          </Button>
          <Button variant="quiet" disabled={busy} onClick={refuse}>
            {t("not_now")}
          </Button>
        </>
      }
    >
      {offer.reason}
    </SpotCard>
  );
}
