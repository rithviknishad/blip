import { FoundCard } from "@/ai/nearby/FoundCard";
import "@/ai/nearby/nearby.css";
import {
  clearFound,
  foundAtom,
  openFound,
  openFoundAtom,
  type Found,
} from "@/ai/nearby/state";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { resetDirector } from "@/components/Director/useDirector";
import { cn } from "@/lib/utils";
import { frameMap, mapAtom } from "@/map/mapAtom";
import { MapMarker } from "@/map/markers/MapMarker";
import { talk } from "@/voice/conversation/talk";
import { useWorld } from "@/world/useWorld";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/** The map comes at least this close to a place that is picked. */
const CLOSE_ZOOM = 16;

/** Places of a kind around me: a pin with a number for each, and the card of one. ADR 0031. */
export function Nearby() {
  const { t } = useTranslation("nearby");
  const world = useWorld();
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const isPicking = useAtomValue(pickingAtom);
  const places = useAtomValue(foundAtom);
  const openId = useAtomValue(openFoundAtom);
  const navigate = useNavigate();
  const onMap = useRouterState({
    select: ({ location }) => location.pathname === "/",
  });
  const open = places.find(({ osm_id }) => osm_id === openId) ?? null;

  // One large thing at a time: another screen ends the search when a card was open.
  useEffect(() => {
    if (!onMap && openId) clearFound();
  }, [onMap, openId]);

  useEffect(() => {
    if (map && open) frameMap(map, insets, open, { minZoom: CLOSE_ZOOM });
  }, [map, open, insets]);

  const select = async (place: Found) => {
    if (!onMap) await navigate({ to: "/" });
    openFound(place); // Before the answers go, or the pins would go with them.
    talk.close();
    resetDirector({ keepFound: true });
  };

  if (isPicking || places.length === 0) return null;
  return (
    <>
      {map &&
        places.map((place, index) => {
          const isOpen = place === open;
          return (
            <MapMarker
              key={place.osm_id}
              map={map}
              position={place}
              anchor="center"
              offset={[0, 0]}
              // The closest on top, and the picked one over all.
              order={isOpen ? 100 : 20 - index}
            >
              <button
                type="button"
                tabIndex={-1}
                className={cn("found-spot", isOpen && "sel")}
                onClick={() => void select(place)}
              >
                <span className="found-pin">{index + 1}</span>
              </button>
            </MapMarker>
          );
        })}
      {/* The pins say nothing to a screen reader. */}
      <nav aria-label={t("list")}>
        {places.map((place, index) => (
          <button
            key={place.osm_id}
            type="button"
            className="glass sr-only z-10 px-3.5 py-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-1/2 focus:-translate-x-1/2"
            onClick={() => void select(place)}
          >
            {t("number", { number: index + 1, name: place.name })}
          </button>
        ))}
      </nav>
      {open && onMap && (
        <FoundCard
          key={open.osm_id}
          place={open}
          number={places.indexOf(open) + 1}
          world={world}
        />
      )}
    </>
  );
}
