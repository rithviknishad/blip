/**
 * The mock server inside the page, for `VITE_MOCK=1`. It answers `fetch`
 * itself instead of using msw's service worker, because the app has its own
 * service worker and a page can have only one.
 */
import { MockDb, seed, type MockState } from "@/mocks/db";
import { createHandlers } from "@/mocks/handlers";
import { getResponse } from "msw";

/** Kept until the tab closes, so a reload shows what was changed. */
const STATE_KEY = "blip.mock.state";
/** Set it to "1" to act as if the private network is off. */
const DOWN_KEY = "blip.mock.down";
/** Set it to "1" before the first start to have the sample chapter too. */
const CHAPTER_KEY = "blip.mock.chapter";

export function startMockServer() {
  const db = new MockDb();
  const saved = sessionStorage.getItem(STATE_KEY);
  if (saved) db.reset(JSON.parse(saved) as MockState);
  else if (sessionStorage.getItem(CHAPTER_KEY) === "1") db.reset(seed(true));
  const handlers = createHandlers(db);

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (!new URL(request.url).pathname.startsWith("/api/"))
      return realFetch(input, init);
    if (!navigator.onLine || sessionStorage.getItem(DOWN_KEY) === "1")
      throw new TypeError("Failed to fetch");
    const response = await getResponse(handlers, request);
    sessionStorage.setItem(STATE_KEY, JSON.stringify(db.state));
    if (!response) throw new Error(`The mock has no route for ${request.url}`);
    return response;
  };
}
