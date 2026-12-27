import { NOWHERE, spotsNear, visit } from "@/map/visited/cells";
import { fakeDevice } from "@/map/visited/fakeDevice";
import { createMemory, memoryAtom, SAVE_EVERY_MS } from "@/map/visited/memory";
import type { Coordinates } from "@/types/place/place";
import sampleWorld from "@contracts/sample-world.json";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = getDefaultStore();
const now = () => store.get(memoryAtom);
const place = (key: string): Coordinates =>
  sampleWorld.places.find((one) => one.key === key)!;
const [JETTY, MARKET] = [place("jetty"), place("market")];
const [PROMENADE, POST] = [place("promenade"), place("post")];

/** Lets everything that waits for the disk go on. */
const settle = () => vi.advanceTimersByTimeAsync(0);
async function start() {
  const { device, openTab } = fakeDevice();
  const memory = createMemory(openTab());
  const close = memory.open();
  await settle();
  return { device, openTab, memory, close };
}
const around = (...places: Coordinates[]) =>
  visit(NOWHERE, places.flatMap(spotsNear)).visited;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  store.set(memoryAtom, null);
  vi.useRealTimers();
});

describe("remember", () => {
  it("marks the ground at once, and says what is new", async () => {
    const { memory } = await start();
    expect(memory.remember(JETTY)).toEqual(spotsNear(JETTY));
    expect(now()!.visited).toEqual(around(JETTY));
    expect(memory.remember(JETTY)).toEqual([]);
  });

  it("does nothing before it is read, or when it is switched off", async () => {
    const { device, openTab } = fakeDevice();
    const memory = createMemory(openTab());
    memory.open();
    expect(memory.remember(JETTY)).toEqual([]);
    await settle();
    await memory.setRecording(false);
    expect(memory.remember(JETTY)).toEqual([]);
    expect(now()!.visited.size).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * SAVE_EVERY_MS);
    expect(device.writes).toEqual([]);
    expect(device.recording).toBe(false);
  });
});

describe("saving", () => {
  it("writes the first cell at once, and then at most every 30 seconds", async () => {
    const { device, memory } = await start();
    memory.remember(JETTY);
    await settle();
    expect(device.writes).toHaveLength(1);
    memory.remember(MARKET);
    await vi.advanceTimersByTimeAsync(20_000);
    memory.remember(POST);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(device.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(device.writes).toHaveLength(2);
    expect(device.saved).toEqual(around(JETTY, MARKET, POST));
    // Nothing new, nothing written.
    await vi.advanceTimersByTimeAsync(10 * SAVE_EVERY_MS);
    expect(device.writes).toHaveLength(2);
  });

  it("writes at once when the page is hidden", async () => {
    const { device, memory } = await start();
    memory.remember(JETTY);
    await settle();
    memory.remember(MARKET);
    await memory.save();
    expect(device.writes).toHaveLength(2);
    expect(device.saved).toEqual(around(JETTY, MARKET));
  });

  it("tries again when it failed", async () => {
    const { device, memory } = await start();
    device.broken = true;
    memory.remember(JETTY);
    await settle();
    expect(device.writes).toHaveLength(0);
    device.broken = false;
    memory.remember(MARKET);
    await vi.advanceTimersByTimeAsync(SAVE_EVERY_MS);
    expect(device.saved).toEqual(around(JETTY, MARKET));
  });

  it("keeps everything for the next start", async () => {
    const { memory, close, openTab } = await start();
    memory.remember(JETTY);
    await settle();
    memory.remember(MARKET);
    await memory.setRecording(false);
    // Closed before the 30 seconds are over.
    close();
    expect(now()).toBeNull();
    await settle();
    createMemory(openTab()).open();
    await settle();
    expect(now()).toEqual({
      visited: around(JETTY, MARKET),
      recording: false,
      broken: false,
    });
  });
});

describe("two tabs", () => {
  it("lose nothing of each other, and stop together", async () => {
    const { device, openTab, memory } = await start();
    memory.remember(JETTY);
    await settle();
    memory.remember(PROMENADE);
    // Another tab, which does not know the promenade yet, saves the market.
    const other = openTab();
    await other.add(spotsNear(MARKET));
    await settle();
    expect(now()!.visited).toEqual(around(JETTY, PROMENADE, MARKET));
    await memory.save();
    expect(device.saved).toEqual(around(JETTY, PROMENADE, MARKET));
    await other.setRecording(false);
    await settle();
    expect(memory.remember(POST)).toEqual([]);
  });
});

describe("forgetting", () => {
  it("deletes what is saved and what still waits, and then goes on", async () => {
    const { device, memory } = await start();
    memory.remember(JETTY);
    await settle();
    memory.remember(MARKET);
    await memory.forget();
    expect(now()).toEqual({ visited: NOWHERE, recording: true, broken: false });
    await vi.advanceTimersByTimeAsync(2 * SAVE_EVERY_MS);
    expect(device.saved.size).toBe(0);
    memory.remember(POST);
    await settle();
    expect(device.saved).toEqual(around(POST));
  });

  it("before a sign-out it also records nothing new", async () => {
    const { device, memory, close } = await start();
    memory.remember(JETTY);
    await settle();
    await memory.forgetAndClose();
    expect(now()).toBeNull();
    // The answer of the server takes a while, and I walk on.
    expect(memory.remember(MARKET)).toEqual([]);
    close();
    await vi.advanceTimersByTimeAsync(2 * SAVE_EVERY_MS);
    expect(device.saved.size).toBe(0);
  });

  it("changes nothing when it fails, and says so", async () => {
    const { device, memory } = await start();
    memory.remember(JETTY);
    await settle();
    device.broken = true;
    await expect(memory.forget()).rejects.toThrow();
    await expect(memory.forgetAndClose()).rejects.toThrow();
    expect(now()!.visited).toEqual(around(JETTY));
  });
});

it("records nothing on a device that keeps nothing", async () => {
  const { device, openTab } = fakeDevice();
  device.broken = true;
  const memory = createMemory(openTab());
  memory.open();
  await settle();
  expect(now()).toEqual({ visited: NOWHERE, recording: false, broken: true });
  expect(memory.remember(JETTY)).toEqual([]);
});
