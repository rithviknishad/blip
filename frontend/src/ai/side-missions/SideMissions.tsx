import { foundAtom } from "@/ai/nearby/state";
import {
  frameAtom,
  memoryAtom,
  offerId,
  openOfferAtom,
  type Offer,
} from "@/ai/side-missions/memory";
import { OfferCard } from "@/ai/side-missions/OfferCard";
import { useNoticing } from "@/ai/side-missions/useNoticing";
import { cardSlotAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { frameMap, mapAtom } from "@/map/mapAtom";
import { MapMarker } from "@/map/markers/MapMarker";
import { fitTo } from "@/map/markers/MissionMarkers";
import { SuggestionMarker } from "@/map/markers/SuggestionMarker";
import { useWorld } from "@/world/useWorld";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/** The height of the objective with a line of Blip. Pixels. */
const TOP_PANEL = 110;
/** The map comes at least this close to an offer that is tapped. */
const CLOSE_ZOOM = 14;

/** Side missions on the map: a "?" for each offer, and the card of one. Packet 3F. */
export function SideMissions() {
  const { t } = useTranslation("suggest");
  const world = useWorld();
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const isPicking = useAtomValue(pickingAtom);
  const docked = useIsDocked();
  const slot = useAtomValue(cardSlotAtom);
  const [openId, setOpenId] = useAtom(openOfferAtom);
  const [frame, setFrame] = useAtom(frameAtom);
  // The places of a search stand alone on the map.
  const isSearch = useAtomValue(foundAtom).length > 0;
  const navigate = useNavigate();
  const onMap = useRouterState({
    select: ({ location }) => location.pathname === "/",
  });

  // An offer goes by itself when its time is over.
  const offers = useAtomValue(memoryAtom).offers.filter(
    ({ until }) => until > world.local_now,
  );
  const open = offers.find((offer) => offerId(offer) === openId) ?? null;
  useNoticing(world, offers.length > 0);

  // One large thing at a time: another screen closes the card.
  useEffect(() => {
    if (!onMap) setOpenId(null);
  }, [onMap, setOpenId]);

  useEffect(() => {
    if (!map || !frame) return;
    // What stands on the map now: the objective, and on a phone the bar with
    // all that is above it.
    const stack = docked ? null : slot?.parentElement;
    const bottom = Math.max(insets.bottom, stack?.offsetHeight ?? 0);
    const free = { ...insets, top: TOP_PANEL, bottom };
    if (frame.length === 1) frameMap(map, insets, frame[0]);
    else fitTo(map, free, frame);
    setFrame(null);
  }, [map, frame, insets, setFrame, docked, slot]);

  // The marker stays in sight when its card covers a part of the map.
  const spot = open?.found;
  useEffect(() => {
    if (map && spot) frameMap(map, insets, spot, { minZoom: CLOSE_ZOOM });
  }, [map, spot, insets]);

  const select = async (offer: Offer) => {
    if (!onMap) await navigate({ to: "/" });
    setOpenId(offerId(offer));
  };

  if (!world.ready || isPicking || isSearch || offers.length === 0) return null;
  return (
    <>
      {map &&
        offers.map((offer) => {
          const isOpen = offer === open;
          return (
            <MapMarker
              key={offerId(offer)}
              map={map}
              position={offer.found}
              anchor="center"
              offset={[0, 0]}
              order={isOpen ? 100 : 0}
            >
              <SuggestionMarker
                selected={isOpen}
                onSelect={() => void select(offer)}
              />
            </MapMarker>
          );
        })}
      {/* The markers say nothing to a screen reader, and no list has the offers. */}
      <nav aria-label={t("list")}>
        {offers.map((offer) => (
          <button
            key={offerId(offer)}
            type="button"
            className="glass sr-only z-10 px-3.5 py-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-1/2 focus:-translate-x-1/2"
            onClick={() => void select(offer)}
          >
            {offer.title}
          </button>
        ))}
      </nav>
      {open && onMap && (
        <OfferCard key={offerId(open)} offer={open} world={world} />
      )}
    </>
  );
}
