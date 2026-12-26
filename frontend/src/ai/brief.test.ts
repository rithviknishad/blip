import { briefKey, canBrief, checkBrief, fetchBrief } from "@/ai/brief";
import { idOf, mission, world } from "@/ai/testWorld";
import type { Brief } from "@/ai/types";
import { MISSION_STATUSES } from "@/engine/types";
import { server } from "@/mocks/server";
import { startSession } from "@/Utils/request/session";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

const SHOWN = ["active", "overdue", "available", "upcoming"];
const brief = (next: string | null, order: string[] = []): Brief => ({
  headline: "Ferry at 6:40 AM.",
  next_mission_id: next,
  reason: "It leaves soon.",
  order,
});

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
});

describe("checkBrief", () => {
  it.each(MISSION_STATUSES)(
    "accepts the next mission only when it is shown: %s",
    (status) => {
      const next = mission(1, { derived: { status } });
      const result = checkBrief(brief(idOf(1)), world({ missions: [next] }));
      expect(result !== null).toBe(SHOWN.includes(status));
    },
  );

  it("refuses null and unknown IDs", () => {
    const next = mission(1, { derived: { status: "upcoming" } });
    expect(checkBrief(brief(null), world({ missions: [next] }))).toBeNull();
    expect(checkBrief(brief(idOf(99)), world({ missions: [next] }))).toBeNull();
  });

  it("drops unknown IDs from order and keeps the rest", () => {
    const a = mission(1, { derived: { status: "upcoming" } });
    const b = mission(2, { derived: { status: "available" } });
    const result = checkBrief(
      brief(idOf(1), [idOf(1), idOf(99), idOf(2)]),
      world({ missions: [a, b] }),
    );
    expect(result?.order).toEqual([idOf(1), idOf(2)]);
  });

  it("refuses an answer with an empty headline or a missing reason", () => {
    const next = mission(1, { derived: { status: "upcoming" } });
    const w = world({ missions: [next] });
    expect(checkBrief({ ...brief(idOf(1)), headline: "  " }, w)).toBeNull();
    expect(
      checkBrief(
        { ...brief(idOf(1)), reason: undefined as unknown as string },
        w,
      ),
    ).toBeNull();
    expect(
      checkBrief({ ...brief(idOf(1)), order: null as unknown as string[] }, w),
    ).toBeNull();
  });

  it("canBrief is true only when one of the four statuses is there", () => {
    expect(
      canBrief(
        world({ missions: [mission(1, { derived: { status: "done" } })] }),
      ),
    ).toBe(false);
    expect(
      canBrief(
        world({ missions: [mission(1, { derived: { status: "locked" } })] }),
      ),
    ).toBe(false);
    expect(
      canBrief(
        world({ missions: [mission(1, { derived: { status: "upcoming" } })] }),
      ),
    ).toBe(true);
  });
});

describe("briefKey", () => {
  it("stays the same when only the clock moves within the day", () => {
    const m = [
      mission(1, { derived: { status: "upcoming" } }),
      mission(2, { derived: { status: "dormant" } }),
    ];
    expect(
      briefKey(world({ local_now: "2026-12-28T06:20", missions: m })),
    ).toBe(briefKey(world({ local_now: "2026-12-28T06:45", missions: m })));
  });

  it("changes with the date, a status, or the set of missions", () => {
    const m = [mission(1, { derived: { status: "upcoming" } })];
    const base = briefKey(
      world({ local_now: "2026-12-28T06:20", missions: m }),
    );
    expect(
      briefKey(world({ local_now: "2026-12-29T06:20", missions: m })),
    ).not.toBe(base);
    const changed = [mission(1, { derived: { status: "available" } })];
    expect(
      briefKey(world({ local_now: "2026-12-28T06:20", missions: changed })),
    ).not.toBe(base);
    const more = [...m, mission(2, { derived: { status: "upcoming" } })];
    expect(
      briefKey(world({ local_now: "2026-12-28T06:20", missions: more })),
    ).not.toBe(base);
  });
});

describe("fetchBrief", () => {
  it("returns the checked answer from the server", async () => {
    const next = mission(1, { derived: { status: "upcoming" } });
    const result = await fetchBrief(world({ missions: [next] }));
    expect(result).toMatchObject({
      next_mission_id: idOf(1),
      order: [idOf(1)],
    });
  });

  it("returns null when the answer names nothing that can be shown", async () => {
    server.use(
      http.post("*/api/v1/ai/brief/", () =>
        HttpResponse.json({
          headline: "x",
          next_mission_id: idOf(99),
          reason: "y",
          order: [],
        }),
      ),
    );
    const next = mission(1, { derived: { status: "upcoming" } });
    expect(await fetchBrief(world({ missions: [next] }))).toBeNull();
  });

  it("returns null after a failure", async () => {
    server.use(
      http.post("*/api/v1/ai/brief/", () =>
        HttpResponse.json(
          { errors: [{ type: "provider_unavailable", msg: "Later." }] },
          { status: 503 },
        ),
      ),
    );
    const next = mission(1, { derived: { status: "upcoming" } });
    expect(await fetchBrief(world({ missions: [next] }))).toBeNull();
  });

  it("returns null after six seconds with no answer", async () => {
    server.use(
      http.post("*/api/v1/ai/brief/", async () => {
        await new Promise((resolve) => setTimeout(resolve, 8_000));
        return HttpResponse.json({
          headline: "x",
          next_mission_id: idOf(1),
          reason: "y",
          order: [],
        });
      }),
    );
    const next = mission(1, { derived: { status: "upcoming" } });
    const started = Date.now();
    expect(await fetchBrief(world({ missions: [next] }))).toBeNull();
    expect(Date.now() - started).toBeLessThan(7_900);
  }, 15_000);
});
