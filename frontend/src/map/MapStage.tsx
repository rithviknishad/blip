import { mapCentreAtom, mapInsetsAtom } from "@/atoms/map";
import { Button } from "@/components/ui/button";
import { getConfig } from "@/config";
import { KeptSource } from "@/map/firstTiles";
import { MAP_PITCH, mapAtom } from "@/map/mapAtom";
import { keepOwnLayers, loadStyle, tilesAddress } from "@/map/style";
import { useMapTheme } from "@/map/theme";
import { useAtomValue, useSetAtom } from "jotai";
import { addProtocol, Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { PMTiles, Protocol } from "pmtiles";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

// The worker is a file of its own, which the bundler must know about.
setWorkerUrl(workerUrl);
const pmtiles = new Protocol();
addProtocol("pmtiles", pmtiles.tile);

/** Opens the map file once, in the way that also keeps its first pieces. */
function openTiles(tilesUrl: string) {
  const address = tilesAddress(tilesUrl);
  if (!pmtiles.get(address)) pmtiles.add(new PMTiles(new KeptSource(address)));
}

/** The families that the styles name. MapLibre draws with them right away. */
const MAP_FONTS = ["Figtree Medium", "Barlow Condensed SemiBold"];
const loadFonts = () =>
  Promise.allSettled(
    MAP_FONTS.map((family) => document.fonts.load(`16px "${family}"`)),
  );

type Problem = "no_tiles" | "load_failed" | "no_webgl";

/**
 * The full-screen map. The root route mounts it once and every screen slides
 * over it, so it is never torn down between routes.
 */
export default function MapStage() {
  const { t } = useTranslation("map");
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const shareMap = useSetAtom(mapAtom);
  const setCentre = useSetAtom(mapCentreAtom);
  const { bottom } = useAtomValue(mapInsetsAtom);
  const theme = useMapTheme();
  const { tiles_url: tilesUrl } = getConfig();
  const [problem, setProblem] = useState<Problem | null>(
    tilesUrl ? null : "no_tiles",
  );
  const [attempt, setAttempt] = useState(0);
  /** MapLibre can change a style in place only after it has loaded. */
  const styleLoaded = useRef(false);
  const label = t("label");

  /** The map lives exactly as long as its element. */
  const mountMap = useCallback(
    (container: HTMLDivElement) => {
      const { map_center: center, map_zoom: zoom } = getConfig();
      let instance: MapLibreMap;
      try {
        instance = new MapLibreMap({
          container,
          center: [center.longitude, center.latitude],
          zoom,
          pitch: MAP_PITCH,
          maxPitch: 75,
          attributionControl: false, // the credit below replaces it
          canvasContextAttributes: { antialias: true },
        });
      } catch {
        setProblem("no_webgl");
        return;
      }
      // Under the markers, which MapLibre adds after the canvas.
      const haze = document.createElement("div");
      haze.className = "haze";
      instance.getCanvas().after(haze);

      const reportCentre = () => {
        const { lat, lng } = instance.getCenter();
        setCentre({ latitude: lat, longitude: lng });
      };
      reportCentre();
      instance.on("moveend", reportCentre);
      instance.on("style.load", () => {
        styleLoaded.current = true;
      });
      instance.on("error", (event) => {
        // One missing tile is normal when offline. A missing file is not.
        if ("sourceId" in event && !("tile" in event))
          setProblem("load_failed");
      });
      instance.on("sourcedata", (event) => {
        if (event.sourceDataType === "metadata")
          setProblem((now) => (now === "load_failed" ? null : now));
      });

      setMap(instance);
      shareMap(instance);
      return () => {
        shareMap(null);
        setMap(null);
        instance.remove();
      };
    },
    [setCentre, shareMap],
  );

  useEffect(() => {
    map?.getCanvas().setAttribute("aria-label", label);
  }, [map, label]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (!map) return;
    let cancelled = false;
    if (tilesUrl) openTiles(tilesUrl);
    void Promise.all([loadStyle(theme, tilesUrl), loadFonts()]).then(
      ([style]) => {
        // After a failure the old style is still set, and only a full reload
        // makes MapLibre ask for the tile file again.
        if (cancelled) return;
        const diff = attempt === 0 && styleLoaded.current;
        styleLoaded.current = diff;
        map.setStyle(style, { diff, transformStyle: keepOwnLayers });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [map, theme, tilesUrl, attempt]);

  const retry = () => {
    pmtiles.tiles.clear();
    setProblem(null);
    setAttempt((count) => count + 1);
  };

  return (
    <div data-map-stage>
      <div id="map" ref={mountMap} />
      {problem && (
        <div className="top pointer-events-none lg:justify-center">
          <div role="status" className="toast glass max-w-md text-sm lg:w-auto">
            <span>{t(problem)}</span>
            {problem === "load_failed" && (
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
