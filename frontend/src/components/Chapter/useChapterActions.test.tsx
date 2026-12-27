import { useChapterActions } from "@/components/Chapter/useChapterActions";
import { seed } from "@/mocks/db";
import { db } from "@/mocks/server";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import type { WorldChapter } from "@/world/types";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

const texts = () => db.state.chapters[0].checklist.map(({ text }) => text);

/** The page of the sample chapter, as it was opened. */
async function openPage() {
  const [chapter] = await queryClient.fetchQuery(queries.chapters());
  return renderHook(() => useChapterActions(chapter as WorldChapter), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  }).result;
}

beforeEach(() => {
  db.reset(seed(true));
  queryClient.clear();
  startSession({
    access: `mock-access.${Date.now() + 60_000}.x`,
    refresh: "mock-refresh",
  });
});

describe("one more item", () => {
  it("keeps what an agent has added since the page was opened", async () => {
    const page = await openPage();
    db.state.chapters[0].checklist.push({
      id: "c0000000-0000-4000-8000-000000000001",
      text: "Passport",
      ticked_for: null,
    });
    await act(() => page.current.add("Torch"));
    expect(texts()).toEqual([
      "Paper lanterns",
      "Camera with a full battery",
      "Warm jacket",
      "Passport",
      "Torch",
    ]);
  });

  it("knows of the one before it, that is still on its way", async () => {
    const page = await openPage();
    await act(() =>
      Promise.all([page.current.add("Torch"), page.current.add("Tea")]),
    );
    expect(texts().slice(-2)).toEqual(["Torch", "Tea"]);
    // And a third one that is there already is refused.
    let taken = true;
    await act(async () => {
      taken = await page.current.add("tea");
    });
    expect(taken).toBe(false);
    expect(texts()).toHaveLength(5);
  });
});
