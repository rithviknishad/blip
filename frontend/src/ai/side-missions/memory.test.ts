import { mayNotice, memoryAtom, remember } from "@/ai/side-missions/memory";
import { endSession, startSession } from "@/Utils/request/session";
import { getDefaultStore } from "jotai";
import { expect, it } from "vitest";

const memory = (offered_at: string | null, noticed: string[] = []) => ({
  offers: [],
  hidden: [],
  offered_at,
  noticed,
});
const three = ["2026-12-28T08:00", "2026-12-28T12:00", "2026-12-28T16:00"];

it.each([
  ["never before", memory(null), "2026-12-28T15:00", true],
  ["2 h 59 min ago", memory("2026-12-28T12:01"), "2026-12-28T15:00", false],
  ["3 h ago", memory("2026-12-28T12:00"), "2026-12-28T15:00", true],
  ["three today", memory(three[2]!, three), "2026-12-28T20:00", false],
  ["three yesterday", memory(three[2]!, three), "2026-12-29T08:00", true],
  [
    "two today, and more that I asked for",
    memory("2026-12-28T16:00", three.slice(1)),
    "2026-12-28T20:00",
    true,
  ],
  [
    "the clock was put back",
    memory("2026-12-28T15:00"),
    "2026-12-28T14:00",
    true,
  ],
])("%s", (_, before, now, may) => {
  expect(mayNotice(before, now)).toBe(may);
});

it("nothing is left on the device after a sign-out", () => {
  startSession({ access: "a", refresh: "b" });
  remember(() => ({ offered_at: "2026-12-28T15:00" }));
  expect(localStorage.getItem("blip.side-missions")).toContain("15:00");
  endSession();
  expect(localStorage.getItem("blip.side-missions")).toBeNull();
  expect(getDefaultStore().get(memoryAtom).offered_at).toBeNull();
});
