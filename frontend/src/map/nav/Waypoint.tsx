import { distanceText } from "@/lib/format";
import { mapAtom } from "@/map/mapAtom";
import type { Drawn } from "@/map/route/guide";
import {
  DRAW_MS,
  putLayers,
  putLine,
  removeLine,
  showUpTo,
  SOURCE,
} from "@/map/route/layers";
import { useAtomValue } from "jotai";
import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";

/** A new line starts to run when it has reached the map, or after this time. */
const PATIENCE_MS = 400;
const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Off with a push, and gently in. */
const eased = (time: number) => 1 - (1 - time) ** 3;

/** Runs the line from the user to the goal. Returns how to stop. */
function drawIn(map: MapLibreMap, onHalf: () => void) {
  let frame = 0;
  let start = 0;
  const asked = performance.now();
  const next = (now: number) => {
    if (!start && (map.isSourceLoaded(SOURCE) || now - asked > PATIENCE_MS))
      start = now;
    const share = start ? eased(Math.min(1, (now - start) / DRAW_MS)) : 0;
    showUpTo(map, share);
    if (share >= 0.5) onHalf();
    if (share < 1) frame = requestAnimationFrame(next);
  };
  next(asked);
  return () => cancelAnimationFrame(frame);
}

/**
 * The line from the user to the place of the active mission, along the streets where
 * they are known, with the distance on it.
 */
export function Waypoint({
  drawn,
  distance,
}: {
  drawn: Drawn | null;
  distance: number | null;
}) {
  const map = useAtomValue(mapAtom);
  const [marker] = useState(() => {
    const element = document.createElement("div");
    element.className = "wp z-2 transition-opacity"; // above the haze
    element.setAttribute("aria-hidden", "true");
    return new Marker({ element });
  });

  // Waits for the style, and comes back after the map was loaded anew.
  const [styled, setStyled] = useState(0);
  useEffect(() => {
    if (!map) return;
    const onStyle = () => {
      putLayers(map);
      setStyled((count) => count + 1);
    };
    if (map.getStyle()) onStyle();
    map.on("style.load", onStyle);
    return () => {
      map.off("style.load", onStyle);
      removeLine(map);
    };
  }, [map]);

  useEffect(() => {
    if (map && styled) putLine(map, drawn);
  }, [map, styled, drawn]);

  const id = drawn?.id;
  useEffect(() => {
    if (!map || !styled || id === undefined) return;
    if (prefersStill()) {
      showUpTo(map, 1);
      return;
    }
    marker.setOpacity("0");
    const stop = drawIn(map, () => marker.setOpacity("1"));
    return () => {
      stop();
      marker.setOpacity("1");
    };
  }, [map, marker, styled, id]);

  const middle = drawn?.middle;
  useEffect(() => {
    if (!map || !middle || distance === null) return void marker.remove();
    marker.getElement().textContent = distanceText(distance);
    marker.setLngLat(middle).addTo(map);
  }, [map, marker, middle, distance]);
  useEffect(() => () => void marker.remove(), [marker]);

  return null;
}
