import { Button } from "@/components/ui/button";
import { distanceText } from "@/lib/format";
import type { Fix } from "@/location/arrival";
import { trackOf } from "@/location/track";
import { watchFixes } from "@/location/watchFixes";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** Puts a file into the downloads of this device. Nothing is sent. */
function save(fixes: readonly Fix[]) {
  const track = trackOf(fixes);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(track)], { type: "application/json" }),
  );
  link.download = `blip-track-${track.starts_at.slice(0, 19).replaceAll(":", "-")}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * Records where this phone goes, into a file on this phone, to try arrivals with
 * a real walk. Only in development: `Arrivals.tsx` leaves it out of a build.
 */
export default function Recorder() {
  const { t } = useTranslation(["common", "mission", "map"]);
  const [recording, setRecording] = useState(false);
  const [fixes, setFixes] = useState<readonly Fix[]>([]);

  useEffect(() => {
    if (!recording) return;
    // The position stops when the screen goes dark.
    const lock = navigator.wakeLock?.request("screen").catch(() => null);
    const stop = watchFixes((fix) => setFixes((all) => [...all, fix]));
    return () => {
      stop();
      void lock?.then((held) => held?.release());
    };
  }, [recording]);

  const start = () => {
    setFixes([]);
    setRecording(true);
  };
  const last = fixes.at(-1);
  return (
    <aside className="glass fixed top-1/3 left-3 z-20 flex items-center gap-2 rounded-lg p-2 lg:left-90">
      {recording ? (
        <>
          <span className="px-2 text-sm tabular-nums">
            {last
              ? `${fixes.length}, ${distanceText(last.accuracy)}`
              : t("map:gps_waiting")}
          </span>
          <Button variant="quiet" onClick={() => setRecording(false)}>
            {t("common:actions.cancel")}
          </Button>
          <Button
            disabled={!last}
            onClick={() => {
              setRecording(false);
              save(fixes);
            }}
          >
            {t("mission:done")}
          </Button>
        </>
      ) : (
        <Button onClick={start}>{t("mission:start")}</Button>
      )}
    </aside>
  );
}
