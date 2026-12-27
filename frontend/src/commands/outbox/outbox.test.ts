import { createDispatcher } from "@/commands/dispatch";
import { passThroughOutbox, type OutgoingWrite } from "@/commands/outbox";
import { brokenStore, fakeDevice } from "@/commands/outbox/fakeDevice";
import type { QueueStore } from "@/commands/outbox/store";
import { withQueue } from "@/commands/outbox/withQueue";
import type { BatchResult, CommandResult } from "@/commands/types";
import { deriveWorld } from "@/engine";
import { seed } from "@/mocks/db";
import { db, server } from "@/mocks/server";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import { getConnection, reportOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { createQueryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { NetworkError } from "@/Utils/request/types";
import { waitingAtom } from "@/Utils/request/waiting";
import { QueryObserver } from "@tanstack/react-query";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ids = (key: "places" | "missions") => db.state[key].map(({ id }) => id);
const [ferry] = db.state.missions;
const [gallery] = db.state.places;
const position = { latitude: 1, longitude: 2, source: "pin" } as const;

/** What the server has been told to do, in the order in which it did it. */
const arrived = () =>
  db.state.events.map(({ event }) => [event.verb, event.command_id] as const);
const verbs = () => arrived().map(([verb]) => verb);

const signIn = () =>
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });

type Way = (write: OutgoingWrite) => Promise<unknown>;
const straight: Way = (write) => passThroughOutbox.send(write);

let open: { close: () => void }[] = [];

/** The app in one tab, with its lists loaded, as a screen would do it. */
async function openTab(
  store: QueueStore & { close?: () => void },
  { way = straight, load = true }: { way?: Way; load?: boolean } = {},
) {
  const queryClient = createQueryClient();
  let time = Date.parse("2026-12-28T06:20:00+05:30");
  const { dispatch, dispatchBatch } = createDispatcher(
    withQueue(
      {
        queryClient,
        outbox: { ...passThroughOutbox, send: (write) => way(write) as never },
        confirm: () => Promise.resolve(true),
        locate: () => Promise.reject(new Error("not here")),
        searchNear: () => null,
        openDirections: () => {},
        deriveWorld,
        now: () => new Date((time += 1000)),
        newId: () => crypto.randomUUID(),
      },
      store,
    ),
  );
  const all = [
    queries.me(),
    queries.missions(),
    queries.places(),
    queries.chapters(),
    queries.events(),
  ];
  const reload = () =>
    Promise.all(
      all.map((options) =>
        queryClient
          .fetchQuery({ ...options, staleTime: 0, retry: false } as never)
          .catch(() => undefined),
      ),
    );
  if (load) await reload();
  const tab = {
    dispatch,
    dispatchBatch,
    queryClient,
    /** What `useReconnect` does now and then, and what a screen does. */
    reload,
    missions: () => queryClient.getQueryData<MissionRead[]>(["missions"]) ?? [],
    places: () => queryClient.getQueryData<PlaceRead[]>(["places"]) ?? [],
    chapters: () => queryClient.getQueryData<ChapterRead[]>(["chapters"]) ?? [],
    events: () => queryClient.getQueryData<EventRead[]>(["events"]) ?? [],
    close: () => store.close?.(),
  };
  open.push(tab);
  return tab;
}

/** Nothing gets through, as in a tunnel. */
function cut() {
  server.use(http.all("*", () => HttpResponse.error()));
  reportOnline(false);
}
/** The tunnel ends. The app notices it when it asks for something. */
async function restore(...tabs: { reload: () => Promise<unknown> }[]) {
  server.resetHandlers();
  await Promise.all(tabs.map((tab) => tab.reload()));
}

const waiting = () => getDefaultStore().get(waitingAtom).count;
const settled = () => vi.waitFor(() => expect(waiting()).toBe(0));
const commandIds = (batch: BatchResult | CommandResult) => batch.batch_id;

const refuse = (
  method: "post" | "patch" | "delete",
  path: string,
  status = 400,
  type = "validation_error",
) =>
  server.use(
    http[method](`*/api/v1/${path}`, () =>
      HttpResponse.json({ errors: [{ type, msg: "No." }] }, { status }),
    ),
  );

/** Ten changes of every sort, where most of them need an earlier one. */
async function tenChanges({
  dispatch,
}: Pick<Awaited<ReturnType<typeof openTab>>, "dispatch">) {
  const results: CommandResult[] = [];
  const done = async <Result extends CommandResult>(
    result: Promise<Result>,
  ) => {
    const value = await result;
    results.push(value);
    expect(value.ok, JSON.stringify(value)).toBe(true);
    return value;
  };
  const place = await done(dispatch("save_place", { name: "Quay", position }));
  const place_id = place.ok ? place.data.id : "";
  const parcel = await done(
    dispatch("create_mission", { title: "Parcel", kind: "chore", place_id }),
  );
  const mission_id = parcel.ok ? parcel.data.id : "";
  await done(
    dispatch("create_mission", {
      title: "Walk",
      kind: "exploration",
      after: [mission_id],
    }),
  );
  await done(dispatch("update_mission", { mission_id, notes: "Two boxes" }));
  await done(dispatch("update_mission", { mission_id, title: "Parcels" }));
  await done(dispatch("complete", { mission_id: ferry.id }));
  await done(dispatch("complete", { mission_id }));
  await done(dispatch("save_place", { place_id, name: "Old quay" }));
  await done(dispatch("delete_place", { place_id: gallery.id }));
  await done(
    dispatch("skip", {
      mission_id: ids("missions")[2],
      occurrence_date: "2026-12-28",
    }),
  );
  return results.map(commandIds);
}

/** What the lists say, without the IDs and times that only the server gives. */
const told = (tab: Awaited<ReturnType<typeof openTab>>) => ({
  missions: tab
    .missions()
    .map(({ created_date: _c, modified_date: _m, ...mission }) => mission),
  places: tab
    .places()
    .map(({ created_date: _c, modified_date: _m, ...place }) => place),
  chapters: tab
    .chapters()
    .map(({ created_date: _c, modified_date: _m, ...chapter }) => chapter),
  events: tab
    .events()
    .map(
      ({
        verb,
        mission,
        place,
        chapter,
        occurrence_date,
        occurred_at,
        source,
      }) => ({
        verb,
        mission,
        place,
        chapter,
        occurrence_date,
        occurred_at: Date.parse(occurred_at),
        source,
      }),
    ),
});

beforeEach(() => {
  signIn();
  reportOnline(true);
});
afterEach(() => {
  // An app of an earlier test must not go on.
  open.forEach((tab) => tab.close());
  open = [];
  toast.dismiss();
  endSession();
  vi.restoreAllMocks();
});

describe("without a connection", () => {
  it("shows ten changes at once, and sends them once and in order", async () => {
    const tab = await openTab(fakeDevice().openTab());
    cut();
    const batches = await tenChanges(tab);
    expect(arrived()).toEqual([]);
    expect(waiting()).toBe(10);
    const shown = told(tab);
    expect(shown.missions.map(({ title }) => title)).toContain("Parcels");
    expect(shown.places.map(({ name }) => name)).toContain("Old quay");

    await restore(tab);
    await settled();
    expect(db.state.events.map(({ event }) => event.batch_id)).toEqual(batches);
    expect(new Set(arrived().map(([, id]) => id)).size).toBe(10);

    // The server's own lists say what the device has said all the time.
    await tab.reload();
    expect(told(tab)).toEqual(shown);
  });

  it("keeps when it happened, and what it came from", async () => {
    const tab = await openTab(fakeDevice().openTab());
    cut();
    const { batch_id } = await tab.dispatch(
      "complete",
      { mission_id: ferry.id },
      { source: "map" },
    );
    await restore(tab);
    await settled();
    expect(db.state.events[0].event).toMatchObject({
      batch_id,
      source: "map",
      occurred_at: expect.stringMatching(/^2026-12-28T00:50:/) as string,
    });
  });

  it("a list that loads while changes wait does not hide them", async () => {
    const tab = await openTab(fakeDevice().openTab());
    server.use(
      http.post("*/api/v1/place/", () =>
        HttpResponse.json({}, { status: 503 }),
      ),
    );
    await tab.dispatch("save_place", { name: "Quay", position });
    const seen = new Set<boolean>();
    tab.queryClient.getQueryCache().subscribe(() => {
      queueMicrotask(() =>
        seen.add(tab.places().some(({ name }) => name === "Quay")),
      );
    });
    await tab.reload();
    expect(ids("places")).toHaveLength(tab.places().length - 1);
    expect([...seen]).toEqual([true]);
  });

  it("a list that was asked for before a change does not hide it either", async () => {
    const tab = await openTab(fakeDevice().openTab());
    cut();
    await tab.dispatch("save_place", { name: "Quay", position });
    server.resetHandlers();
    // This answer is old when it comes: it was made before the place was.
    let come = () => {};
    const gate = new Promise<void>((resolve) => (come = resolve));
    const old = { count: 3, results: db.state.places.toReversed() };
    server.use(
      http.get(
        "*/api/v1/place/",
        async () => {
          await gate;
          return HttpResponse.json(old);
        },
        { once: true },
      ),
    );
    const names = () => tab.places().map(({ name }) => name);
    const seen: boolean[] = [];
    tab.queryClient
      .getQueryCache()
      .subscribe(() => seen.push(names().includes("Quay")));
    const loading = tab.reload();
    await vi.waitFor(() => expect(verbs()).toEqual(["created"]));
    await settled();
    come();
    await loading;
    await tab.reload();
    expect(names()).toContain("Quay");
    expect(seen).not.toContain(false);
  });

  it("says that something is gone when it is not on the device", async () => {
    const tab = await openTab(fakeDevice().openTab());
    cut();
    const mission_id = "20000000-0000-4000-8000-0000000000ff";
    expect(
      await tab.dispatch("update_mission", { mission_id, title: "X" }),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(waiting()).toBe(0);
  });

  it("a device that keeps nothing says that nothing was saved", async () => {
    const tab = await openTab(brokenStore);
    cut();
    expect(
      await tab.dispatch("save_place", { name: "Quay", position }),
    ).toMatchObject({ ok: false, error: { code: "offline" } });
    expect(tab.places().some(({ name }) => name === "Quay")).toBe(false);
  });

  it("nothing overtakes what waits when the storage breaks", async () => {
    const tab = fakeDevice().openTab();
    let broken = false;
    const { dispatch, places } = await openTab({
      ...tab,
      update: (account, change) =>
        broken
          ? Promise.reject(new Error("Full"))
          : tab.update(account, change),
    });
    cut();
    const quay = await dispatch("save_place", { name: "Quay", position });
    broken = true;
    server.resetHandlers();
    reportOnline(true);
    // It needs the place, which the server does not know yet.
    expect(
      await dispatch("create_mission", {
        title: "Parcel",
        kind: "chore",
        place_id: quay.ok ? quay.data.id : "",
      }),
    ).toMatchObject({ ok: false, error: { code: "offline" } });
    expect(arrived()).toEqual([]);
    expect(places().map(({ name }) => name)).toContain("Quay");
  });

  it("with a connection, such a device works as any other", async () => {
    const tab = await openTab(brokenStore);
    const before = told(tab).places;
    const { ok, results, undo } = await tab.dispatchBatch([
      { name: "save_place", args: { name: "A", position } },
      { name: "save_place", args: { name: "B", position } },
    ]);
    const names = () => tab.places().map(({ name }) => name);
    expect(ok).toBe(true);
    expect(names()).toEqual(expect.arrayContaining(["A", "B"]));
    await results[0].undo!();
    expect(names()).not.toContain("A");
    await undo!();
    expect(told(tab).places).toEqual(before);
    expect(verbs()).toEqual(["created", "created", "undone", "undone"]);
  });

  it("does not let anyone wait for a server that says nothing", async () => {
    const tab = await openTab(fakeDevice().openTab(), {
      way: () => new Promise(() => {}),
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const answer = tab.dispatch("save_place", { name: "Quay", position });
    await vi.advanceTimersByTimeAsync(4100);
    expect((await answer).ok).toBe(true);
    expect(waiting()).toBe(1);
  });
});

describe("chapters and lists without a connection", () => {
  const FESTIVAL = "a0000000-0000-4000-8000-000000000001";
  const PIER = "20000000-0000-4000-8000-000000000022";
  type Tab = Awaited<ReturnType<typeof openTab>>;

  const changes: [
    string,
    (tab: Tab) => Promise<BatchResult | CommandResult>,
  ][] = [
    [
      "a new chapter with its missions",
      ({ dispatchBatch }) =>
        dispatchBatch([
          {
            name: "create_chapter",
            args: {
              ref: "new-1",
              title: "Exam month",
              starts_on: "2027-01-04",
              checklist: ["Pens", "A clock"],
            },
          },
          {
            name: "create_mission",
            args: {
              title: "First exam",
              kind: "main",
              chapter_id: "new-1",
              checklist: ["Ruler"],
            },
          },
        ]),
    ],
    [
      "another list, and the focus",
      ({ dispatch }) =>
        dispatch("update_chapter", {
          chapter_id: FESTIVAL,
          title: "Lights",
          checklist: ["Warm jacket", "Tea", "paper lanterns"],
          focus: true,
        }),
    ],
    [
      "a chapter that is ended",
      ({ dispatch }) =>
        dispatch("update_chapter", { chapter_id: FESTIVAL, ended: true }),
    ],
    [
      "a chapter that moves",
      ({ dispatch }) =>
        dispatch("move_chapter", { chapter_id: FESTIVAL, days: 2 }),
    ],
    [
      "a chapter that goes, without its missions",
      ({ dispatch }) => dispatch("delete_chapter", { chapter_id: FESTIVAL }),
    ],
    [
      "a chapter that goes, with its missions",
      ({ dispatch }) =>
        dispatch("delete_chapter", {
          chapter_id: FESTIVAL,
          with_missions: true,
        }),
    ],
    [
      "ticks on a chapter",
      ({ dispatch }) =>
        dispatch("tick_items", {
          chapter_id: FESTIVAL,
          items: ["warm jacket", "Camera with a full battery"],
        }),
    ],
    [
      "a tick that goes, on a mission",
      ({ dispatch }) =>
        dispatch("tick_items", {
          mission_id: PIER,
          items: ["Scissors"],
          ticked: false,
        }),
    ],
    [
      "another list on a mission, out of its chapter",
      ({ dispatch }) =>
        dispatch("update_mission", {
          mission_id: PIER,
          checklist: ["Step ladder", "Gloves"],
          chapter_id: null,
          optional: true,
        }),
    ],
  ];

  it.each(changes)(
    "%s: the device says what the server will",
    async (_, make) => {
      db.reset(seed(true));
      const tab = await openTab(fakeDevice().openTab());
      const before = told(tab);
      cut();
      const result = await make(tab);
      expect(result.ok, JSON.stringify(result)).toBe(true);
      const shown = told(tab);
      expect(shown).not.toEqual(before);
      expect(db.state.events).toEqual([]);

      await restore(tab);
      await settled();
      await tab.reload();
      expect(told(tab)).toEqual(shown);
    },
  );

  it.each(changes)("%s: and back again", async (_, make) => {
    db.reset(seed(true));
    const tab = await openTab(fakeDevice().openTab());
    const { events: _none, ...before } = told(tab);
    const result = await make(tab);
    await settled();

    // It was sent, and is taken back where nothing gets through.
    cut();
    expect((await result.undo?.())?.ok).toBe(true);
    const { events, ...shown } = told(tab);
    const sorted = (lists: typeof shown) =>
      Object.values(lists).map((rows) =>
        (rows as { id: string }[]).toSorted((a, b) => a.id.localeCompare(b.id)),
      );
    expect(sorted(shown)).toEqual(sorted(before));
    expect(events[0].verb).toBe("undone");

    await restore(tab);
    await settled();
    await tab.reload();
    const { events: _all, ...after } = told(tab);
    expect(sorted(after)).toEqual(sorted(before));
  });

  it("a move that arrived without its answer is not shown twice", async () => {
    db.reset(seed(true));
    let lost = false;
    const tab = await openTab(fakeDevice().openTab(), {
      way: async (write) => {
        const answer = await straight(write);
        if (lost) return answer;
        lost = true;
        reportOnline(false);
        throw new NetworkError();
      },
    });
    const days = () => [
      tab.chapters()[0].starts_on,
      tab.missions().find(({ id }) => id === PIER)!.starts_on,
    ];
    const move = tab.dispatch("move_chapter", {
      chapter_id: FESTIVAL,
      days: 1,
    });
    await vi.waitFor(() => expect(lost).toBe(true));
    // The lists have it already, and the change still waits for its answer.
    await tab.reload();
    await move;
    expect(days()).toEqual(["2026-12-29", "2026-12-29"]);
    reportOnline(true);
    await settled();
    expect(days()).toEqual(["2026-12-29", "2026-12-29"]);
  });

  it("an undo of another list keeps the ticks since, and what was added", async () => {
    db.reset(seed(true));
    const tab = await openTab(fakeDevice().openTab());
    cut();
    const list = () =>
      tab
        .chapters()[0]
        .checklist.map(({ text, ticked_for }) => [text, ticked_for !== null]);
    const edited = await tab.dispatch("update_chapter", {
      chapter_id: FESTIVAL,
      checklist: ["Tea", "Warm jacket"],
    });
    await tab.dispatch("tick_items", {
      chapter_id: FESTIVAL,
      items: ["Warm jacket"],
    });
    expect(list()).toEqual([
      ["Tea", false],
      ["Warm jacket", true],
    ]);
    await edited.undo?.();
    expect(list()).toEqual([
      ["Paper lanterns", true],
      ["Camera with a full battery", false],
      ["Warm jacket", true],
    ]);
  });
});

describe("closed in the middle", () => {
  /** Where the app is closed, while it sends one of the ten. */
  const moments = {
    "before it leaves": async (close: () => void) => {
      close();
      return new Promise(() => {});
    },
    "when the server has it, and before the answer": async (
      close: () => void,
      write: OutgoingWrite,
    ) => {
      await straight(write);
      close();
      return new Promise(() => {});
    },
    "when the answer is there, and nothing was noted": async (
      close: () => void,
      write: OutgoingWrite,
    ) => {
      const answer = await straight(write);
      close();
      return answer;
    },
    // Not closed at all: the connection goes in that moment.
    "when the answer is lost on the way": async (
      _close: () => void,
      write: OutgoingWrite,
    ) => {
      await straight(write);
      reportOnline(false);
      throw new NetworkError();
    },
  };
  const cases = Object.entries(moments).flatMap(([when, moment]) =>
    [1, 2, 6, 10].map((nth) => [when, nth, moment] as const),
  );

  it.each(cases)(
    "%s, at number %i: once and in order",
    async (_, nth, moment) => {
      const device = fakeDevice();
      const store = device.openTab();
      let count = 0;
      const first = await openTab(store, {
        way: (write) =>
          ++count === nth
            ? moment(() => store.close(), write)
            : straight(write),
      });
      cut();
      const batches = await tenChanges(first);
      const shown = told(first);
      await restore(first);
      await vi.waitFor(() => expect(count).toBeGreaterThanOrEqual(nth));
      await vi.waitFor(() =>
        expect(arrived().length).toBeGreaterThanOrEqual(nth - 1),
      );

      reportOnline(true);
      const second = await openTab(device.openTab());
      await vi.waitFor(() => expect(device.saved.size).toBe(0));
      expect(db.state.events.map(({ event }) => event.batch_id)).toEqual(
        batches,
      );
      await second.reload();
      expect(told(second)).toEqual(shown);
    },
  );

  it("opens without a connection with what it had", async () => {
    const device = fakeDevice();
    const first = await openTab(device.openTab());
    cut();
    await tenChanges(first);
    const shown = told(first);
    first.close();

    const second = await openTab(device.openTab(), { load: false });
    // `me` is among the saved queries. The rest is left out: the queue has it.
    second.queryClient.setQueryData(["me"], db.state.user);
    for (const kind of ["missions", "places", "events"])
      second.queryClient.setQueryData([kind], []);
    // The first screen reads `me`, and that is all that happens.
    new QueryObserver(second.queryClient, {
      ...queries.me(),
      retry: false,
    }).subscribe(() => {});
    await vi.waitFor(() => expect(told(second)).toEqual(shown));
    expect(waiting()).toBe(10);
  });
});

describe("two tabs", () => {
  it("send nothing twice, and everything in order", async () => {
    const device = fakeDevice();
    const sent: string[] = [];
    const way: Way = async (write) => {
      sent.push(write.command_id);
      // Long enough for the other tab to send the same one.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return straight(write);
    };
    const one = await openTab(device.openTab(), { way });
    const two = await openTab(device.openTab(), { way });
    cut();
    const batches: string[] = [];
    for (const [index, tab] of [one, two, one, two, one, two].entries())
      batches.push(
        (await tab.dispatch("save_place", { name: `Quay ${index}`, position }))
          .batch_id,
      );
    // Each tab shows what the other one did.
    expect(told(one).places).toEqual(told(two).places);
    await restore(one, two);
    await vi.waitFor(() => expect(device.saved.size).toBe(0));
    await settled();
    expect(sent).toHaveLength(6);
    expect(db.state.events.map(({ event }) => event.batch_id)).toEqual(batches);
  });

  it("an older list of one tab does not hide what the other one has", async () => {
    const device = fakeDevice();
    const one = await openTab(device.openTab());
    const two = await openTab(device.openTab());
    await one.reload();
    // Someone else adds a place, and only the second tab has seen it.
    db.state.places.push({ ...gallery, id: crypto.randomUUID(), name: "Quay" });
    await two.reload();
    cut();
    await two.dispatch("complete", { mission_id: ferry.id });
    for (const tab of [one, two])
      await vi.waitFor(() =>
        expect(tab.places().map(({ name }) => name)).toContain("Quay"),
      );
  });

  it("the second goes on when the first is closed while it sends", async () => {
    const device = fakeDevice();
    const store = device.openTab();
    const one = await openTab(store, {
      way: async (write) => {
        await straight(write);
        store.close();
        return new Promise(() => {});
      },
    });
    const two = await openTab(device.openTab());
    cut();
    await one.dispatch("save_place", { name: "A", position });
    await two.dispatch("save_place", { name: "B", position });
    await restore(one);
    await restore(two);
    await vi.waitFor(() => expect(device.saved.size).toBe(0));
    expect(verbs()).toEqual(["created", "created"]);
  });
});

describe("a change that the server refuses", () => {
  const notice = () => vi.spyOn(toast, "error").mockReturnValue(1);
  const words = (spy: ReturnType<typeof notice>) =>
    spy.mock.calls.map(([text]) => text);

  it("goes away with those that need it, and one notice says which", async () => {
    const told = notice();
    const tab = await openTab(fakeDevice().openTab());
    cut();
    const place = await tab.dispatch("save_place", { name: "Quay", position });
    const place_id = place.ok ? place.data.id : "";
    const parcel = await tab.dispatch("create_mission", {
      title: "Parcel",
      kind: "chore",
      place_id,
    });
    const mission_id = parcel.ok ? parcel.data.id : "";
    await tab.dispatch("complete", { mission_id });
    await tab.dispatch("complete", { mission_id: ferry.id });
    server.resetHandlers();
    refuse("post", "place/");
    await tab.reload();
    await settled();

    // The one that needs nothing of it has arrived.
    expect(arrived()).toHaveLength(1);
    expect(db.state.events[0].event.mission).toBe(ferry.id);
    expect(words(told)).toEqual([
      '3 changes didn\'t go through and were taken back: new "Quay", new "Parcel", finishing "Parcel".',
    ]);
    expect(tab.places().some(({ id }) => id === place_id)).toBe(false);
    expect(tab.missions().some(({ id }) => id === mission_id)).toBe(false);
    expect(tab.events()).toHaveLength(1);
  });

  it("a chapter that is refused takes its new missions along, by name", async () => {
    const told = notice();
    const tab = await openTab(fakeDevice().openTab());
    cut();
    const trip = await tab.dispatch("create_chapter", { title: "Trip" });
    await tab.dispatch("create_mission", {
      title: "Dinner",
      kind: "main",
      chapter_id: trip.ok ? trip.data.id : "",
    });
    server.resetHandlers();
    refuse("post", "chapter/");
    await tab.reload();
    await settled();
    expect(words(told)).toEqual([
      '2 changes didn\'t go through and were taken back: new "Trip", new "Dinner".',
    ]);
    expect(arrived()).toEqual([]);
  });

  it("is taken back field by field: later changes stay", async () => {
    const told = notice();
    const tab = await openTab(fakeDevice().openTab());
    const mission_id = ferry.id;
    const old = tab.missions().find(({ id }) => id === mission_id);
    cut();
    await tab.dispatch("update_mission", { mission_id, after: [mission_id] });
    await tab.dispatch("update_mission", { mission_id, notes: "Early" });
    await restore(tab);
    await settled();
    expect(words(told)).toHaveLength(1);
    expect(words(told)[0]).toContain(`changes to "${ferry.title}"`);
    expect(tab.missions().find(({ id }) => id === mission_id)).toMatchObject({
      after: old?.after,
      notes: "Early",
    });
  });

  it("because it is gone: everything about it goes together", async () => {
    const told = notice();
    const tab = await openTab(fakeDevice().openTab());
    const mission_id = ferry.id;
    cut();
    await tab.dispatch("update_mission", { mission_id, notes: "Early" });
    await tab.dispatch("complete", { mission_id });
    db.state.missions = db.state.missions.filter(({ id }) => id !== mission_id);
    await restore(tab);
    await settled();
    expect(arrived()).toEqual([]);
    expect(words(told)).toEqual([
      `2 changes didn't go through and were taken back: changes to "${ferry.title}", finishing "${ferry.title}".`,
    ]);
  });

  it("the notice comes again until it is read", async () => {
    const device = fakeDevice();
    const told = notice();
    const tab = await openTab(device.openTab());
    cut();
    await tab.dispatch("save_place", { name: "Quay", position });
    server.resetHandlers();
    refuse("post", "place/");
    await tab.reload();
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    tab.close();

    await openTab(device.openTab());
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(2));
    expect(words(told)[1]).toBe(words(told)[0]);
    const { action } = told.mock.calls[1][1] as unknown as {
      action: { onClick: () => void };
    };
    action.onClick();
    await vi.waitFor(() => expect(device.saved.size).toBe(0));
    await openTab(device.openTab());
    expect(told).toHaveBeenCalledTimes(2);
  });

  it("is an answer, not a notice, for someone who still waits", async () => {
    const told = notice();
    const tab = await openTab(fakeDevice().openTab());
    refuse("post", "place/", 409, "cycle");
    expect(
      await tab.dispatch("save_place", { name: "Quay", position }),
    ).toMatchObject({ ok: false, error: { code: "server", detail: "No." } });
    expect(told).not.toHaveBeenCalled();
    expect(waiting()).toBe(0);
    expect(tab.places().some(({ name }) => name === "Quay")).toBe(false);
  });

  it("is no loss when it was to be deleted, and is gone already", async () => {
    const told = notice();
    const tab = await openTab(fakeDevice().openTab());
    cut();
    await tab.dispatch("delete_mission", { mission_id: ferry.id });
    db.state.missions = db.state.missions.filter(({ id }) => id !== ferry.id);
    await restore(tab);
    await settled();
    expect(told).not.toHaveBeenCalled();
  });
});

describe("undo", () => {
  it("of a change that waits removes it, and nothing is ever sent", async () => {
    const tab = await openTab(fakeDevice().openTab());
    const before = told(tab);
    cut();
    const place = await tab.dispatch("save_place", { name: "Quay", position });
    await tab.dispatch("create_mission", {
      title: "Parcel",
      kind: "chore",
      place_id: place.ok ? place.data.id : "",
    });
    expect(waiting()).toBe(2);
    expect(await place.undo!()).toMatchObject({ ok: true });
    // The mission at that place cannot be without it.
    expect(waiting()).toBe(0);
    expect(told(tab)).toEqual(before);
    await restore(tab);
    expect(arrived()).toEqual([]);
  });

  it("of a sent change waits in the queue, and shows at once", async () => {
    const tab = await openTab(fakeDevice().openTab());
    const before = told(tab);
    const mission_id = ferry.id;
    const place_id = db.state.missions.find((m) => m.place)!.place!;
    const results = [
      await tab.dispatch("update_mission", { mission_id, notes: "New" }),
      await tab.dispatch("delete_place", { place_id }),
      await tab.dispatch("delete_mission", { mission_id: ids("missions")[1] }),
      await tab.dispatch("complete", { mission_id }),
    ];
    cut();
    for (const { undo } of results.toReversed())
      expect(await undo!()).toMatchObject({ ok: true });
    expect(waiting()).toBe(4);
    const sorted = <Row extends { id: string }>(rows: Row[]) =>
      rows.toSorted((a, b) => a.id.localeCompare(b.id));
    const same = () => {
      expect(sorted(told(tab).missions)).toEqual(sorted(before.missions));
      expect(sorted(told(tab).places)).toEqual(sorted(before.places));
      const undone = new Set(tab.events().map(({ reverts }) => reverts));
      const done = tab.events().find(({ verb }) => verb === "completed");
      expect(undone.has(done!.id)).toBe(true);
    };
    same();
    await restore(tab);
    await settled();
    await tab.reload();
    same();
    expect(verbs().slice(4)).toEqual(["undone", "undone", "undone", "undone"]);
  });

  it("of a change that may have arrived goes after it", async () => {
    let lost = true;
    const tab = await openTab(fakeDevice().openTab(), {
      async way(write) {
        const answer = await straight(write);
        if (!lost) return answer;
        lost = false;
        reportOnline(false);
        throw new NetworkError();
      },
    });
    const before = told(tab).places;
    const place = await tab.dispatch("save_place", { name: "Quay", position });
    expect(place.ok).toBe(true);
    await place.undo!();
    expect(waiting()).toBe(2);
    expect(told(tab).places).toEqual(before);
    await restore(tab);
    await settled();
    expect(verbs()).toEqual(["created", "undone"]);
    expect(told(tab).places).toEqual(before);
  });

  it("of a batch that was half sent undoes the sent half only", async () => {
    let count = 0;
    const tab = await openTab(fakeDevice().openTab(), {
      way(write) {
        if (++count === 2) cut();
        return straight(write);
      },
    });
    const save = (name: string) => ({
      name: "save_place" as const,
      args: { name, position },
    });
    const { ok, undo } = await tab.dispatchBatch([
      save("A"),
      save("B"),
      save("C"),
    ]);
    expect(ok).toBe(true);
    expect(verbs()).toEqual(["created"]);
    await undo!();
    const names = () => tab.places().map(({ name }) => name);
    expect(names()).not.toEqual(expect.arrayContaining(["A"]));
    await restore(tab);
    await settled();
    await tab.reload();
    for (const name of ["A", "B", "C"]) expect(names()).not.toContain(name);
  });

  it("of a refused change is no loss, and still undoes the rest", async () => {
    const lost = vi.spyOn(toast, "error");
    const tab = await openTab(fakeDevice().openTab());
    let count = 0;
    server.use(
      http.post("*/api/v1/place/", () => {
        if (++count === 1) return;
        reportOnline(false);
        return HttpResponse.error();
      }),
    );
    const { undo } = await tab.dispatchBatch([
      { name: "save_place", args: { name: "A", position } },
      { name: "save_place", args: { name: "B", position } },
    ]);
    await undo!();
    server.resetHandlers();
    refuse("post", "place/");
    await tab.reload();
    await settled();
    await tab.reload();
    expect(verbs()).toEqual(["created", "undone"]);
    expect(tab.places().map(({ name }) => name)).not.toContain("A");
    expect(lost).not.toHaveBeenCalled();
  });

  it("of a batch still undoes the first part when the last was refused", async () => {
    vi.spyOn(toast, "error").mockReturnValue(1);
    let count = 0;
    const tab = await openTab(fakeDevice().openTab(), {
      way(write) {
        if (++count === 2) cut();
        return straight(write);
      },
    });
    const { undo } = await tab.dispatchBatch([
      { name: "save_place", args: { name: "A", position } },
      { name: "save_place", args: { name: "B", position } },
    ]);
    server.resetHandlers();
    refuse("post", "place/");
    await tab.reload();
    await settled();
    expect((await undo!()).ok).toBe(true);
    expect(verbs()).toEqual(["created", "undone"]);
  });

  it("without an event takes back what waits first", async () => {
    const tab = await openTab(fakeDevice().openTab());
    await tab.dispatch("save_place", { name: "Sent", position });
    await tab.reload();
    cut();
    await tab.dispatch("save_place", { name: "Waits", position });
    const names = () => tab.places().map(({ name }) => name);
    expect((await tab.dispatch("undo", {})).ok).toBe(true);
    expect(names()).toContain("Sent");
    expect(names()).not.toContain("Waits");
    expect(waiting()).toBe(0);
  });
});

describe("the session", () => {
  it("a session that ends keeps the queue for the next sign-in", async () => {
    const device = fakeDevice();
    const tab = await openTab(device.openTab());
    server.use(
      http.post("*/api/v1/place/", () =>
        HttpResponse.json({ errors: [] }, { status: 401 }),
      ),
      http.post("*/api/v1/auth/token/refresh/", () =>
        HttpResponse.json({ errors: [] }, { status: 401 }),
      ),
    );
    await tab.dispatch("save_place", { name: "Quay", position });
    const [queue] = device.saved.values();
    expect(queue.entries).toHaveLength(1);
    // The copy of the lists goes with the session.
    await vi.waitFor(() =>
      expect([...device.saved.values()][0].base).toEqual({}),
    );
    expect(waiting()).toBe(0);
    tab.queryClient.clear(); // as index.tsx does

    server.resetHandlers();
    signIn();
    await tab.reload();
    await vi.waitFor(() => expect(device.saved.size).toBe(0));
    expect(verbs()).toEqual(["created"]);
    expect(tab.places().map(({ name }) => name)).toContain("Quay");
  });

  it("another account never gets them", async () => {
    const device = fakeDevice();
    const tab = await openTab(device.openTab());
    cut();
    await tab.dispatch("save_place", { name: "Quay", position });
    endSession();
    tab.queryClient.clear();

    server.resetHandlers();
    const mine = db.state.user.id;
    db.state.user.id = "90000000-0000-4000-8000-000000000002";
    const seen = new Set<string>();
    tab.queryClient
      .getQueryCache()
      .subscribe(() => tab.places().forEach(({ name }) => seen.add(name)));
    await new Promise((resolve) => setTimeout(resolve));
    // The lists come before it is known whose they are.
    server.use(
      http.get(
        "*/api/v1/user/me/",
        async () => {
          await vi.waitFor(() => expect(tab.places()).not.toEqual([]));
          return HttpResponse.json(db.state.user);
        },
        { once: true },
      ),
    );
    signIn();
    await tab.reload();
    await tab.dispatch("save_place", { name: "Hers", position });
    expect(seen).toContain("Hers");
    expect(seen).not.toContain("Quay");
    expect(verbs()).toEqual(["created"]);
    expect(db.state.places.map(({ name }) => name)).not.toContain("Quay");
    expect([...device.saved.keys()]).toEqual([mine]);
  });

  it("a sign-out can throw them away", async () => {
    const device = fakeDevice();
    const tab = await openTab(device.openTab());
    cut();
    await tab.dispatch("save_place", { name: "Quay", position });
    await getDefaultStore().get(waitingAtom).discard();
    expect(waiting()).toBe(0);
    expect(device.saved.size).toBe(0);
    await restore(tab);
    expect(arrived()).toEqual([]);
  });
});

describe("a server in trouble", () => {
  it.each([
    ["500", () => HttpResponse.json({}, { status: 500 })],
    ["503", () => HttpResponse.json({}, { status: 503 })],
    [
      "the page of a proxy",
      () => HttpResponse.html("<p>No</p>", { status: 404 }),
    ],
    ["the sign-in page of a train", () => HttpResponse.html("<p>Hi</p>")],
  ])(
    "%s: tries again, with a pause that grows to a minute",
    async (_, page) => {
      const tab = await openTab(fakeDevice().openTab());
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let tries = 0;
      server.use(
        http.post("*/api/v1/place/", () => {
          tries++;
          return page();
        }),
      );
      // Real time for the requests, and fake time for the pauses.
      const real = () =>
        new Promise<void>((resolve) => {
          const { port1, port2 } = new MessageChannel();
          let left = 200;
          port1.onmessage = () => {
            if (--left > 0) return port2.postMessage(null);
            port1.close();
            resolve();
          };
          port2.postMessage(null);
        });
      const saved = await tab.dispatch("save_place", {
        name: "Quay",
        position,
      });
      expect(saved.ok).toBe(true);
      expect(getConnection()).toBe("online");
      expect(tries).toBe(1);
      for (const seconds of [1, 2, 4, 8, 16, 32, 60, 60]) {
        const before = tries;
        vi.advanceTimersByTime(seconds * 1000 - 1);
        await real();
        expect(tries, `before ${seconds} s`).toBe(before);
        vi.advanceTimersByTime(1);
        await vi
          .waitFor(() => expect(tries).toBe(before + 1), { interval: 0 })
          .catch(async () => {
            await real();
            expect(tries, `after ${seconds} s`).toBe(before + 1);
          });
        await real();
      }
      server.resetHandlers();
      vi.advanceTimersByTime(60_000);
      vi.useRealTimers();
      await settled();
      expect(verbs()).toEqual(["created"]);
    },
  );
});
