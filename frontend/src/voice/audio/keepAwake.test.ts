import { keepAwake } from "@/voice/audio/keepAwake";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let locks: { release: ReturnType<typeof vi.fn> }[];
let visible: DocumentVisibilityState;

beforeEach(() => {
  locks = [];
  visible = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visible,
  );
});
afterEach(() => vi.unstubAllGlobals());

const support = (refused = false) =>
  vi.stubGlobal("navigator", {
    wakeLock: {
      request: vi.fn(async () => {
        if (refused) throw new DOMException("", "NotAllowedError");
        const lock = { release: vi.fn(async () => undefined) };
        locks.push(lock);
        return lock;
      }),
    },
  });

async function turn(to: DocumentVisibilityState) {
  visible = to;
  document.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
}

it("asks again when the page returns, until it is let go", async () => {
  support();
  const letGo = await keepAwake();
  expect(locks).toHaveLength(1);
  await turn("hidden");
  expect(locks).toHaveLength(1);
  await turn("visible");
  expect(locks).toHaveLength(2);
  letGo();
  expect(locks[1].release).toHaveBeenCalledOnce();
  await turn("visible");
  expect(locks).toHaveLength(2);
});

it("does nothing without support, or when it is refused", async () => {
  vi.stubGlobal("navigator", {});
  (await keepAwake())();
  support(true);
  (await keepAwake())();
  expect(locks).toEqual([]);
});
