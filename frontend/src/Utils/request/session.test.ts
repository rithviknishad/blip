import { server } from "@/mocks/server";
import placeApi from "@/types/place/placeApi";
import { getConnection } from "@/Utils/request/connectivity";
import query from "@/Utils/request/query";
import {
  endSession,
  getAccessToken,
  isSignedIn,
  startSession,
  subscribeSession,
} from "@/Utils/request/session";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

const REFRESH = "*/api/v1/auth/token/refresh/";
const expired = { access: "mock-access.1.old", refresh: "mock-refresh.old" };
const loadPlaces = () => query(placeApi.list)();

let refreshes = 0;
beforeEach(() => {
  refreshes = 0;
  server.events.removeAllListeners();
  server.events.on("request:start", ({ request }) => {
    if (request.url.endsWith("/auth/token/refresh/")) refreshes++;
  });
  startSession(expired);
});

describe("an expired access token", () => {
  it("is replaced silently, and the request is sent again", async () => {
    const listener = vi.fn();
    const stop = subscribeSession(listener);
    expect(isSignedIn()).toBe(true);
    expect((await loadPlaces()).count).toBeGreaterThan(0);
    expect(getAccessToken()).not.toBe(expired.access);
    expect(refreshes).toBe(1);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it("causes one refresh, however many requests fail together", async () => {
    await Promise.all(Array.from({ length: 6 }, loadPlaces));
    expect(refreshes).toBe(1);
  });
});

describe("when the refresh fails", () => {
  it("signs out after a real 401", async () => {
    server.use(
      http.post(REFRESH, () => HttpResponse.json({}, { status: 401 })),
    );
    const listener = vi.fn();
    const stop = subscribeSession(listener);
    await expect(loadPlaces()).rejects.toMatchObject({ status: 401 });
    expect(isSignedIn()).toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });

  it.each([400, 403, 429, 500, 502])(
    "keeps the tokens after a %i",
    async (status) => {
      server.use(http.post(REFRESH, () => HttpResponse.json({}, { status })));
      await expect(loadPlaces()).rejects.toBeInstanceOf(HTTPError);
      expect(isSignedIn()).toBe(true);
      expect(getAccessToken()).toBe(expired.access);
    },
  );

  it("keeps the tokens when the network drops, and works again later", async () => {
    server.use(http.post(REFRESH, () => HttpResponse.error()));
    await expect(loadPlaces()).rejects.toBeInstanceOf(NetworkError);
    expect(isSignedIn()).toBe(true);
    expect(getConnection()).toBe("unreachable");

    server.resetHandlers();
    await expect(loadPlaces()).resolves.toBeDefined();
    expect(getConnection()).toBe("online");
  });
});

it("follows a sign-out in another tab, and no silent refresh there", () => {
  const listener = vi.fn();
  const stop = subscribeSession(listener);
  const key = "blip.refresh";
  const from = (oldValue: string | null, newValue: string | null) =>
    window.dispatchEvent(
      new StorageEvent("storage", { key, oldValue, newValue }),
    );
  from("a", "b");
  expect(listener).not.toHaveBeenCalled();
  from("b", null);
  from(null, "c");
  expect(listener).toHaveBeenCalledTimes(2);
  stop();
});

it("a 401 without a session does not ask for a refresh", async () => {
  endSession();
  await expect(loadPlaces()).rejects.toMatchObject({ status: 401 });
  expect(refreshes).toBe(0);
});
