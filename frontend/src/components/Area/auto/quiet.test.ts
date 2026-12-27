import { remember } from "@/components/Area/auto/memory";
import { keepNoticesAtom, useKeptAreas } from "@/components/Area/useKeptAreas";
import { db } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { keepAreas } = vi.hoisted(() => ({
  keepAreas: vi.fn((_areas: unknown[]) => Promise.resolve("kept")),
}));
vi.mock("@/lib/keptAreas", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  filesHere: () => Promise.resolve(new Set()),
  hasRoom: () => Promise.resolve(true),
  keepAreas,
}));

const CELL = "10/542/361";
const MB = 1_000_000;

/** An area of this size is ready. Gives how many questions there are, and how many files came. */
async function open(bytes: number, byItself: boolean) {
  db.state.areas = [{ ...db.state.areas[0]!, cell: CELL, bytes, name: "Rome" }];
  remember(() => ({ seen: byItself ? { [CELL]: Date.now() } : {} }));
  renderHook(() => useKeptAreas(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  });
  await act(async () => {
    for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r));
  });
  const questions = getDefaultStore().get(keepNoticesAtom);
  return [questions.length, keepAreas.mock.calls.length];
}

beforeEach(() => {
  keepAreas.mockClear();
  getDefaultStore().set(keepNoticesAtom, []);
  startSession({
    access: `mock-access.${Date.now() + 60_000}.x`,
    refresh: "mock-refresh.x",
  });
  reportOnline(true);
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "connection");
});
const on = (type: string) => Object.assign(navigator, { connection: { type } });

it("asks about a big area that I unlocked", async () => {
  expect(await open(60 * MB, false)).toEqual([1, 0]);
});

it("never asks about one that came by itself, and leaves it on the server", async () => {
  expect(await open(60 * MB, true)).toEqual([0, 0]);
});

it("does not take it on a mobile connection either", async () => {
  on("cellular");
  expect(await open(60 * MB, true)).toEqual([0, 0]);
});

it("takes it on a connection that costs nothing", async () => {
  on("wifi");
  expect(await open(60 * MB, true)).toEqual([0, 1]);
});

it("takes a small one on any connection", async () => {
  on("cellular");
  expect(await open(20 * MB, true)).toEqual([0, 1]);
});
