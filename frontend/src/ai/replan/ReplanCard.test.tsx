import { confirmPlan, planAtom } from "@/ai/replan/confirmPlan";
import type { Effect } from "@/ai/replan/effects";
import { OpenPlanCard, ReplanCard } from "@/ai/replan/ReplanCard";
import { sampleWorldAt } from "@/ai/testWorld";
import { askInDialog } from "@/atoms/confirm";
import { cardSlotAtom } from "@/atoms/hud";
import { dispatchBatch, type Command } from "@/commands";
import { db } from "@/mocks/server";
import { endSession, startSession } from "@/Utils/request/session";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/atoms/confirm", () => ({ askInDialog: vi.fn(async () => false) }));

const FERRY = "20000000-0000-4000-8000-000000000001";
const STALL = "20000000-0000-4000-8000-000000000002";
const PARCEL = "20000000-0000-4000-8000-000000000004";
const store = getDefaultStore();

const later: Command[] = [
  {
    name: "set_days",
    args: {
      mission_id: FERRY,
      days: [
        { date: "2026-12-28", window_start: "07:10", window_end: "07:40" },
      ],
    },
  },
  {
    name: "update_mission",
    args: { mission_id: STALL, window_start: "09:30", window_end: "13:30" },
  },
];

/** What the server holds of every time. */
const times = () =>
  db.state.missions.map(
    ({ id, starts_on, due_on, window_start, window_end, overrides }) => ({
      id,
      starts_on,
      due_on,
      window_start,
      window_end,
      overrides,
    }),
  );

const screenIs = (wide: boolean) =>
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) =>
      ({
        matches: wide,
        media,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );

/** Sends a batch as the director does, and shows the card on a wide screen. */
function send(commands: Command[]) {
  screenIs(true);
  render(<OpenPlanCard />);
  return dispatchBatch(commands, {
    source: "voice",
    confirm: confirmPlan(sampleWorldAt("2026-12-28T06:20")),
  });
}

/** The card, once it listens. It takes the focus in the same moment. */
async function card() {
  const found = await screen.findByRole("region", {
    name: "Change 2 missions?",
  });
  await waitFor(() => expect(found).toContainElement(focused()));
  return found;
}
const focused = () => document.activeElement as HTMLElement;

beforeEach(() =>
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  }),
);
afterEach(() => act(() => store.set(planAtom, null)));

describe("a plan", () => {
  it("shows what changes, and sends nothing before the yes", async () => {
    const before = times();
    const answer = send(later);
    const rows = within(await card()).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Catch the ferry6:40 AM–7:10 AM7:10 AM–7:40 AM"),
      expect.stringContaining(
        "Open the market stall9:00 AM–1:00 PM9:30 AM–1:30 PM",
      ),
    ]);
    expect(within(rows[0]!).getByText("6:40 AM–7:10 AM").tagName).toBe("DEL");
    expect(db.state.events).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Change them" }));
    const batch = await answer;
    expect(batch.ok).toBe(true);
    expect(screen.queryByRole("region")).toBeNull();
    const events = db.state.events.map(({ event }) => event);
    expect(events).toHaveLength(2);
    expect(new Set(events.map(({ batch_id }) => batch_id)).size).toBe(1);
    expect(times()).not.toEqual(before);

    expect((await batch.undo?.())?.ok).toBe(true);
    expect(times()).toEqual(before);
  });

  it.each([
    ["No", () => fireEvent.click(screen.getByRole("button", { name: "No" }))],
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
  ])("%s changes nothing", async (_, refuse) => {
    const answer = send(later);
    await card();
    refuse();
    const { ok, results, undo } = await answer;
    expect(ok).toBe(false);
    expect(results).toMatchObject([
      { error: { code: "declined" } },
      { error: { code: "declined" } },
    ]);
    expect(undo).toBeNull();
    expect(db.state.events).toEqual([]);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("is answered with no by the next question, and by a sign-out", async () => {
    const confirm = confirmPlan(sampleWorldAt("2026-12-28T06:20"));
    const first = send(later);
    await card();
    const { effects } = store.get(planAtom)!;
    let second: Promise<boolean>;
    act(() => {
      second = Promise.resolve(confirm({ commands: [], source: "voice" }));
    });
    expect((await first).ok).toBe(false);
    expect(await second!).toBe(false);

    const third = new Promise<boolean>((answer) =>
      act(() => store.set(planAtom, { effects, answer })),
    );
    act(() => endSession());
    expect(await third).toBe(false);
  });

  it("stands where the card of a mission stands on a phone", async () => {
    screenIs(false);
    const slot = document.body.appendChild(document.createElement("div"));
    store.set(cardSlotAtom, slot);
    render(<OpenPlanCard />);
    const answer = vi.fn();
    act(() => store.set(planAtom, { effects: [], answer }));
    expect(slot).toContainElement(await screen.findByRole("region"));
    act(() => store.set(cardSlotAtom, null));
    slot.remove();
  });
});

describe("what the card cannot show goes to the dialog", () => {
  const asked = vi.mocked(askInDialog);

  it.each<[string, Command[]]>([
    [
      "a delete",
      [...later, { name: "delete_mission", args: { mission_id: PARCEL } }],
    ],
    [
      "a new title",
      [
        later[0]!,
        {
          name: "update_mission",
          args: { mission_id: STALL, title: "New", window_start: "09:30" },
        },
      ],
    ],
    [
      "a change that no row shows",
      [
        ...later,
        {
          // The ferry has a time of its own on every date, so nothing moves.
          name: "update_mission",
          args: { mission_id: FERRY, window_start: "05:00" },
        },
      ].filter(({ name }) => name === "update_mission") as Command[],
    ],
    [
      "one mission that moves, and one that stays",
      [
        later[1]!,
        {
          name: "update_mission",
          args: { mission_id: PARCEL, due_on: "2026-12-28" },
        },
      ],
    ],
  ])("%s", async (_, commands) => {
    const { ok } = await send(commands);
    expect(ok).toBe(false);
    expect(store.get(planAtom)).toBeNull();
    const [request] = asked.mock.lastCall!;
    expect(request.commands).toHaveLength(commands.length);
    expect(db.state.events).toEqual([]);
  });
});

describe("ReplanCard", () => {
  const effect = (patch: Partial<Effect>): Effect => ({
    mission_id: STALL,
    title: "Open the market stall",
    kind: "main",
    before: "9:00 AM–1:00 PM",
    after: "6:30 PM–8:00 PM",
    problem: null,
    ...patch,
  });

  it.each([
    ["missed", "That time has already passed."],
    ["closed", "The place is closed then."],
    ["blocked", "It waits for a mission that ends later."],
  ] as const)("says the problem %s in words", (problem, words) => {
    render(
      <ReplanCard effects={[effect({ problem })]} onAnswer={() => undefined} />,
    );
    expect(screen.getByRole("listitem")).toHaveTextContent(words);
  });

  it("names a mission once, with every change below it", () => {
    render(
      <ReplanCard
        effects={[
          effect({}),
          effect({ mission_id: FERRY, title: "Catch the ferry" }),
          effect({ before: "tomorrow, 9:00 AM", after: "Off" }),
        ]}
        onAnswer={() => undefined}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("tomorrow, 9:00 AM");
    expect(screen.getByRole("heading")).toHaveTextContent("Change 2 missions?");
  });

  it("crosses out nothing on a mission that only gets a problem", () => {
    const stays = effect({ before: "6:30 PM–8:00 PM", problem: "blocked" });
    const { container } = render(
      <ReplanCard effects={[stays]} onAnswer={() => undefined} />,
    );
    expect(container.querySelector("del")).toBeNull();
    expect(screen.getAllByText("6:30 PM–8:00 PM")).toHaveLength(1);
  });

  it("takes the focus to its title, and gives it back", async () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const { unmount } = render(
      <ReplanCard effects={[effect({})]} onAnswer={() => undefined} />,
    );
    expect(screen.getByRole("heading")).toHaveFocus();
    unmount();
    await waitFor(() => expect(opener).toHaveFocus());
    opener.remove();
  });
});
