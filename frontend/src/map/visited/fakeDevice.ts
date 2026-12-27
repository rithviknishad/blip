/** For tests: one browser, whose tabs share what is saved. */
import { NOWHERE, visit, type Spot } from "@/map/visited/cells";
import type { VisitedStore } from "@/map/visited/storage";

/** A device that notes each time something is written. */
export function fakeDevice() {
  const device = {
    saved: NOWHERE,
    recording: true,
    writes: [] as (readonly Spot[])[],
    broken: false,
  };
  const others = new Set<() => void>();
  const check = async () => {
    await Promise.resolve();
    if (device.broken) throw new Error("No database");
  };
  const openTab = (): VisitedStore => {
    let mine = () => {};
    const tell = () => others.forEach((other) => other !== mine && other());
    return {
      async load() {
        await check();
        return { visited: device.saved, recording: device.recording };
      },
      async add(spots) {
        await check();
        device.writes.push(spots);
        device.saved = visit(device.saved, spots).visited;
        tell();
      },
      async setRecording(on) {
        await check();
        device.recording = on;
        tell();
      },
      async clear() {
        await check();
        device.saved = NOWHERE;
        tell();
      },
      onChange(listener) {
        mine = listener;
        others.add(listener);
      },
    };
  };
  return { device, openTab };
}
