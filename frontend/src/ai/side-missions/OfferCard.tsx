import { openOfferAtom, type Offer } from "@/ai/side-missions/memory";
import { accept, decline } from "@/ai/side-missions/offers";
import { say } from "@/ai/side-missions/say";
import { cardSlotAtom } from "@/atoms/hud";
import { mapInsetsAtom } from "@/atoms/map";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { Button } from "@/components/ui/button";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { distanceText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import type { World } from "@/world/types";
import { useAtomValue, useSetAtom } from "jotai";
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

/** The gap between the command bar and the bottom of the phone screen. */
const BOTTOM_GAP = 18;

/** One offer: what, why, how far, and yes or no. Stands where a mission's card does. */
export function OfferCard({ offer, world }: { offer: Offer; world: World }) {
  const { t } = useTranslation(["suggest", "common"]);
  const docked = useIsDocked();
  const slot = useAtomValue(cardSlotAtom);
  const setInsets = useSetAtom(mapInsetsAtom);
  const setOpen = useSetAtom(openOfferAtom);
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  // The map keeps the marker in the part that stays free.
  useEffect(() => {
    const stack = slot?.parentElement;
    if (docked || !card.current || !stack) return;
    const observer = new ResizeObserver(() => {
      // Hidden while the user types. The map stays where it is.
      if (card.current?.offsetHeight)
        setInsets({ left: 0, bottom: stack.offsetHeight + BOTTOM_GAP });
    });
    observer.observe(card.current);
    observer.observe(stack);
    return () => {
      observer.disconnect();
      setInsets({ left: 0, bottom: 0 });
    };
  }, [docked, slot, setInsets]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A field and a dialog have their own Escape.
      if (document.activeElement?.closest("form, [role=dialog]")) return;
      setOpen(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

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

  const content = (
    <section ref={card} aria-label={offer.title} className="card glass">
      <header>
        <MissionIcon kind="suggestion" className="size-9.5 flex-none" />
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="disp outline-none">
            {offer.title}
          </h2>
          {world.position && (
            <p className="sub">
              {t("away", {
                distance: distanceText(
                  metresBetween(world.position, offer.found),
                ),
              })}
            </p>
          )}
        </div>
        <Button
          variant="icon"
          className="focus-ring"
          aria-label={t("common:actions.close")}
          onClick={() => setOpen(null)}
        >
          <XIcon aria-hidden />
        </Button>
      </header>
      <p className="mt-2 text-ink-soft">{offer.reason}</p>
      <div className="acts">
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
      </div>
    </section>
  );
  if (docked) return content;
  return slot && createPortal(content, slot);
}
