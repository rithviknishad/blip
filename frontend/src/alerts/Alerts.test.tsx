import { Alerts } from "@/alerts/Alerts";
import { MINUTE_MS } from "@/alerts/planSender";
import { dispatch } from "@/commands";
import { db } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { waitingAtom } from "@/Utils/request/waiting";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/router", () => ({ router: { navigate: vi.fn() } }));

const FERRY = "20000000-0000-4000-8000-000000000001";
/** Monday in the sample world, 20 minutes before the first mission. */
const MONDAY = new Date("2026-12-28T06:20:00+05:30");

/** Every plan that reached the server: what it says about the ferry today. */
const plans: string[][] = [];
/** The one of the mock server. */
let real: typeof window.fetch;

beforeEach(() => {
  vi.useFakeTimers({ now: MONDAY, shouldAdvanceTime: true });
  plans.length = 0;
  real = window.fetch;
  window.fetch = async (input, init) => {
    if (String(input).endsWith("/alert/plan/"))
      plans.push(
        (JSON.parse(String(init?.body)) as { mission_id: string; at: string }[])
          .filter(({ mission_id }) => mission_id === FERRY)
          .map(({ at }) => at),
      );
    return real(input, init);
  };
  db.state.subscriptions = [{ id: "phone", endpoint: "https://push.example" }];
  startSession({
    access: `mock-access.${Date.now() + 86_400_000}.a`,
    refresh: "mock-refresh.a",
  });
  reportOnline(true);
});
afterEach(() => {
  window.fetch = real;
});

const open = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Alerts />
    </QueryClientProvider>,
  );
const realTimeout = window.setTimeout;
/** Lets time pass, and the answers of the server arrive, which take real time. */
async function wait(ms: number) {
  for (let step = 0; step < 20; step++)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms / 20);
      await new Promise((resolve) => realTimeout(resolve, 5));
    });
}

it("sends the plan when the app opens, and after a change", async () => {
  open();
  await wait(2000);
  expect(plans).toHaveLength(1);
  expect(plans[0]).toHaveLength(4);
  expect(plans[0][0]).toBe("2026-12-28T00:55:00.000Z");

  await act(() => dispatch("complete", { mission_id: FERRY }));
  await wait(5000);
  expect(plans).toHaveLength(1);
  await wait(MINUTE_MS);
  expect(plans.at(-1)).toHaveLength(3);
  expect(db.state.alertPlan.map(({ at }) => at)).not.toContain(plans[0][0]);
});

it("a change just before the phone is locked goes out at once", async () => {
  open();
  await wait(2000);
  await act(() => dispatch("skip", { mission_id: FERRY }));
  await wait(100);
  expect(plans).toHaveLength(1);
  const visibility = vi.spyOn(document, "visibilityState", "get");
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  await wait(100);
  expect(plans).toHaveLength(2);
  expect(plans[1]).toHaveLength(3);
});

it("sends nothing while no device shows alerts", async () => {
  db.state.subscriptions = [];
  open();
  await wait(5000);
  expect(plans).toEqual([]);
});

it("sends nothing that comes from an old copy", async () => {
  // Saved on this device before an agent changed the day.
  queryClient.setQueryData(queries.missions().queryKey, []);
  window.fetch = async (input, init) => {
    if (String(input).includes("/mission/")) throw new TypeError("No network");
    if (String(input).endsWith("/alert/plan/")) plans.push([]);
    return real(input, init);
  };
  open();
  await wait(5000);
  expect(plans).toEqual([]);
});

it("makes the plan again when the settings were changed elsewhere", async () => {
  open();
  await wait(200);
  db.state.alertSettings.minutes_before = 30;
  await wait(2000);
  expect(plans[0][0]).toBe("2026-12-28T00:55:00.000Z");
  await wait(MINUTE_MS);
  expect(plans).toHaveLength(2);
  // 6:10 is over, so the next ferry is the one on Wednesday, at 14:00.
  expect(plans[1][0]).toBe("2026-12-30T08:00:00.000Z");
});

it("does not say on the phone what the app has just said", async () => {
  vi.setSystemTime(new Date("2026-12-28T10:00:00+05:30"));
  const [ferry, stall] = db.state.missions;
  // The ferry has no end today, so the stall waits for the word that it is done.
  ferry.overrides[1].window_end = null;
  stall.window_end = "11:00";
  open();
  await wait(2000);
  await act(() => dispatch("complete", { mission_id: FERRY }));
  await wait(1000);
  const hide = vi.spyOn(document, "visibilityState", "get");
  hide.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  await wait(100);
  expect(plans).toHaveLength(2);
  const kinds = db.state.alertPlan.map(({ kind }) => kind);
  expect(kinds).toContain("starts");
  expect(kinds).not.toContain("opens");
});

it("waits until the server has every change", async () => {
  const store = getDefaultStore();
  const waiting = store.get(waitingAtom);
  store.set(waitingAtom, { ...waiting, count: 1 });
  open();
  await wait(5000);
  expect(plans).toEqual([]);
  await act(async () => store.set(waitingAtom, { ...waiting, count: 0 }));
  await wait(2000);
  expect(plans).toHaveLength(1);
});
