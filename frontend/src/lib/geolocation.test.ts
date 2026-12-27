import {
  getDevicePosition,
  LocationError,
  noteWatched,
} from "@/lib/geolocation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HERE = { latitude: 9.97, longitude: 76.26, accuracy: 12 };
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

const ask = vi.fn<Geolocation["getCurrentPosition"]>();
/** The browser gives up after the time that it was given, as Chrome does. */
const staysSilent = (code = TIMEOUT) =>
  ask.mockImplementation((_found, failed, options) => {
    setTimeout(
      () => failed?.({ code, PERMISSION_DENIED } as GeolocationPositionError),
      options?.timeout,
    );
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: ask } });
});
afterEach(() => {
  noteWatched(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  ask.mockReset();
});

describe("getDevicePosition", () => {
  it("gives what the device says, to 10 cm", async () => {
    ask.mockImplementation((found) =>
      found({
        coords: { ...HERE, latitude: 9.97000004 },
      } as GeolocationPosition),
    );
    noteWatched({ ...HERE, latitude: 1 });
    expect(await getDevicePosition()).toEqual(HERE);
  });

  it("while I stand still, gives what the watch heard last, and soon", async () => {
    staysSilent();
    noteWatched(HERE);
    const answer = getDevicePosition();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await answer).toEqual(HERE);
  });

  it("without a watch, waits longer and then says so", async () => {
    staysSilent();
    noteWatched(HERE);
    noteWatched(null);
    const answer = getDevicePosition().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(14_999);
    await vi.advanceTimersByTimeAsync(1);
    expect(await answer).toEqual(new LocationError("unavailable"));
  });

  it("a refusal is a refusal, whatever was heard before", async () => {
    staysSilent(PERMISSION_DENIED);
    noteWatched(HERE);
    const answer = getDevicePosition().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await answer).toMatchObject({ code: "denied" });
  });
});
