import { mapCentreAtom, mapInsetsAtom } from "@/atoms/map";
import { Button } from "@/components/ui/button";
import { getConfig } from "@/config";
import { keepFile } from "@/map/keptFile";
import { LockedLayer } from "@/map/locked/LockedLayer";
import { lookOf } from "@/map/locked/look";
import { MAP_PITCH, mapAtom } from "@/map/mapAtom";
import { firstName, keepOwnLayers, loadStyle } from "@/map/style";
import { useMapTheme } from "@/map/theme";
import {
  absolute,
  forgetFiles,
  serveMap,
  setWorld,
  WORLD_SOURCE,
} from "@/map/tiles";
import { useCity, useUnlocked } from "@/map/useUnlocked";
import { useAtomValue, useSetAtom } from "jotai";
import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

// The worker is a file of its own, which the bundler must know about.
setWorkerUrl(workerUrl);
serveMap();

/** The families that the styles name. MapLibre draws with them right away. */
const MAP_FONTS = ["Figtree Medium", "Barlow Condensed SemiBold"];
const loadFonts = () =>
  Promise.allSettled(
    MAP_FONTS.map((family) => document.fonts.load(`16px "${family}"`)),
  );

interface Stage {
  map: MapLibreMap;
  locked: LockedLayer;
}

/**
 * The full-screen map. The root route mounts it once and every screen slides
 * over it, so it is never torn down between routes.
 */
export default function MapStage() {
  const { t } = useTranslation("map");
  const [stage, setStage] = useState<Stage | null>(null);
  const shareMap = useSetAtom(mapAtom);
  const setCentre = useSetAtom(mapCentreAtom);
  const { bottom } = useAtomValue(mapInsetsAtom);
  const theme = useMapTheme();
  const [problem, setProblem] = useState<"load_failed" | "no_webgl" | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  const { city, cityFailed } = useCity(attempt);
  useUnlocked(stage, city);
  /** MapLibre can change a style in place only after it has loaded. */
  const styleLoaded = useRef(false);
  const label = t("label");

  /** The map lives exactly as long as its element. */
  const mountMap = useCallback(
    (container: HTMLDivElement) => {
      const {
        map_center: center,
        map_zoom: zoom,
        tiles_base: base,
      } = getConfig();
      const world = absolute(`${base}world.pmtiles`);
      setWorld(world);
      let map: MapLibreMap;
      try {
        map = new MapLibreMap({
          container,
          center: [center.longitude, center.latitude],
          zoom,
          minZoom: 1,
          maxZoom: 20,
          pitch: MAP_PITCH,
          maxPitch: 75,
          attributionControl: false, // the credit below replaces it
          canvasContextAttributes: { antialias: true },
        });
      } catch {
        setProblem("no_webgl");
        return;
      }
      // For the browser tests, which look around the whole world.
      if (import.meta.env.VITE_MOCK === "1")
        Object.assign(window, { blipMap: map });
      const locked = new LockedLayer();
      // Under the markers, which MapLibre adds after the canvas.
      const haze = document.createElement("div");
      haze.className = "haze";
      map.getCanvas().after(haze);

      const reportCentre = () => {
        const { lat, lng } = map.getCenter();
        setCentre({ latitude: lat, longitude: lng });
      };
      reportCentre();
      map.on("moveend", reportCentre);
      // Also after the phone took the graphics memory away in the background.
      map.on("style.load", () => {
        styleLoaded.current = true;
        if (!map.getLayer(locked.id))
          map.addLayer(locked, firstName(map.getStyle().layers));
      });
      map.on("error", (event) => {
        // One missing tile is normal when offline. A missing file is not.
        if ("sourceId" in event && !("tile" in event))
          setProblem("load_failed");
      });
      map.on("sourcedata", (event) => {
        // Only the world can fail to load, so only the world can come back.
        if (
          event.sourceId === WORLD_SOURCE &&
          event.sourceDataType === "metadata"
        )
          setProblem((now) => (now === "load_failed" ? null : now));
      });
      // The first map is drawn. From now on, the world is there without a network.
      map.once("load", () => void keepFile(world));

      setStage({ map, locked });
      shareMap(map);
      return () => {
        shareMap(null);
        setStage(null);
        map.remove();
      };
    },
    [setCentre, shareMap],
  );

  useEffect(() => {
    stage?.map.getCanvas().setAttribute("aria-label", label);
  }, [stage, label]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (!stage) return;
    const { map, locked } = stage;
    let cancelled = false;
    void Promise.all([loadStyle(theme), loadFonts()]).then(([style]) => {
      // After a failure the old style is still set, and only a full reload
      // makes MapLibre ask for the map again.
      if (cancelled) return;
      const diff = attempt === 0 && styleLoaded.current;
      styleLoaded.current = diff;
      locked.setLook(lookOf(theme, style));
      map.setStyle(style, { diff, transformStyle: keepOwnLayers });
    });
    return () => {
      cancelled = true;
    };
  }, [stage, theme, attempt]);

  const retry = () => {
    forgetFiles();
    setProblem(null);
    setAttempt((count) => count + 1);
  };
  const shown = problem ?? (cityFailed ? "load_failed" : null);

  return (
    <div data-map-stage>
      <div id="map" ref={mountMap} />
      {shown && (
        // In the middle, because the parts of the HUD stand along the edges.
        <div className="pointer-events-none absolute inset-0 z-2 grid content-center justify-items-center p-4">
          <div
            role="status"
            className="toast glass pointer-events-auto max-w-md text-sm lg:w-auto"
          >
            <span>{t(shown)}</span>
            {shown === "load_failed" && (
              <Button onClick={retry}>{t("retry")}</Button>
            )}
          </div>
        </div>
      )}
      <footer>
        <a
          className="credit focus-ring"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          // A sheet at the bottom pushes it up, so it stays readable.
          style={bottom ? { bottom: bottom + 3 } : undefined}
        >
          {t("credit")}
        </a>
      </footer>
    </div>
  );
}
