import { STORAGE_KEYS } from "@/lib/storage";
import {
  clearAccountData,
  queryClient,
  startPersistence,
} from "@/Utils/request/queryClient";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const saved = () => localStorage.getItem(STORAGE_KEYS.queries);
/** Longer than the app waits before it saves. */
const LATER_MS = 1000;

function load(name: string) {
  queryClient
    .getQueryCache()
    .build(queryClient, { queryKey: [name], meta: { persist: true } })
    .setData({ name });
}

beforeEach(async () => {
  vi.useFakeTimers();
  await startPersistence();
});

afterEach(async () => {
  await clearAccountData();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

test("what was loaded is saved a moment later", () => {
  load("ferry");
  vi.advanceTimersByTime(LATER_MS);
  expect(saved()).toContain("ferry");
});

test("nothing is saved again after a sign-out, not even an empty copy", async () => {
  load("ferry");
  vi.advanceTimersByTime(LATER_MS);
  await clearAccountData();
  expect(saved()).toBeNull();
  vi.advanceTimersByTime(LATER_MS);
  expect(saved()).toBeNull();
});

test("a save that waits during the sign-out does not bring the data back", async () => {
  load("ferry");
  vi.advanceTimersByTime(LATER_MS);
  load("market");
  await clearAccountData();
  vi.advanceTimersByTime(LATER_MS);
  expect(saved()).toBeNull();
});
