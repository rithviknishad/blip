import type { Outcome } from "@/ai/director";
import {
  CLOSED,
  voiceReducer,
  type VoiceEvent,
  type VoiceState,
} from "@/components/Voice/state";
import { describe, expect, it } from "vitest";

const answers = [
  { label: "Yes, delete", tap: { type: "say", text: "Yes" } } as const,
];
const states = {
  closed: CLOSED,
  listening: { type: "listening", words: "Post the parcel", level: 0.4 },
  thinking: { type: "thinking", words: "Post the parcel" },
  answer: { type: "answer", line: "On the map." },
  question: { type: "question", line: "Delete it?", answers },
  speaking: { type: "speaking", line: "On the map." },
  silent: { type: "silent" },
  error: { type: "error", code: "provider" },
  offline: { type: "offline" },
} as const satisfies Record<string, VoiceState>;
type Name = keyof typeof states;

const done = (reply: string): Outcome => ({
  type: "done",
  reply,
  mission_id: null,
  batch: null,
});
const outcome = (value: Outcome, aloud?: boolean): VoiceEvent => ({
  type: "outcome",
  outcome: value,
  aloud,
});
const failedBecause = (
  reason: "offline" | "limit" | "unavailable" | "commands",
) => outcome({ type: "failed", reason, error: null, undo: null });

const fresh = { type: "listening", words: "", level: 0 };
const heard = { type: "listening", words: "And then", level: 0 };
const thinking = { type: "thinking", words: "And then" };
const closed = { type: "closed" };
const offline = { type: "offline" };
const denied = { type: "error", code: "permission_denied" };

/** Every event, with each state that it changes. In all others it does nothing. */
const table: [string, VoiceEvent, Partial<Record<Name, object>>][] = [
  [
    "open",
    { type: "open" },
    {
      closed: fresh,
      answer: fresh,
      silent: fresh,
      error: fresh,
      offline: fresh,
    },
  ],
  [
    "partial",
    { type: "partial", words: "And then" },
    {
      listening: { ...heard, level: 0.4 },
      thinking: heard,
      answer: heard,
      question: heard,
    },
  ],
  [
    "partial without words",
    { type: "partial", words: "" },
    { listening: { ...fresh, level: 0.4 } },
  ],
  [
    "final",
    { type: "final", words: "And then" },
    { listening: thinking, answer: thinking, question: thinking },
  ],
  [
    "final without words",
    { type: "final", words: " " },
    { listening: { type: "silent" } },
  ],
  [
    "level",
    { type: "level", level: 0.7 },
    { listening: { ...states.listening, level: 0.7 } },
  ],
  ["stop", { type: "stop" }, { listening: closed }],
  [
    "send_now",
    { type: "send_now" },
    { listening: { type: "thinking", words: "Post the parcel" } },
  ],
  [
    "outcome: done",
    outcome(done("Parcel after 4 PM.")),
    { thinking: { type: "answer", line: "Parcel after 4 PM." } },
  ],
  [
    "outcome: done, aloud",
    outcome(done("Parcel after 4 PM."), true),
    { thinking: { type: "speaking", line: "Parcel after 4 PM." } },
  ],
  ["outcome: done, nothing to say", outcome(done("")), { thinking: fresh }],
  [
    "outcome: question",
    outcome({
      type: "question",
      question: "Delete it?",
      answers: [...answers],
    }),
    { thinking: states.question },
  ],
  [
    "outcome: list",
    outcome({ type: "list", kind: "chore" }),
    { thinking: closed },
  ],
  ["outcome: declined", outcome({ type: "declined" }), { thinking: fresh }],
  ["outcome: cancelled", outcome({ type: "cancelled" }), {}],
  ["outcome: offline", failedBecause("offline"), { thinking: offline }],
  [
    "outcome: unavailable",
    failedBecause("unavailable"),
    { thinking: states.error },
  ],
  ["outcome: limit", failedBecause("limit"), { thinking: states.error }],
  ["outcome: commands", failedBecause("commands"), { thinking: states.error }],
  ["spoken", { type: "spoken" }, { speaking: states.answer }],
  ["interrupted", { type: "interrupted" }, { speaking: fresh }],
  [
    "failed",
    { type: "failed", code: "permission_denied" },
    {
      listening: denied,
      thinking: denied,
      answer: denied,
      question: denied,
      speaking: denied,
    },
  ],
  [
    "failed: network",
    { type: "failed", code: "network" },
    {
      listening: offline,
      thinking: offline,
      answer: offline,
      question: offline,
      speaking: offline,
    },
  ],
  [
    "close",
    { type: "close" },
    {
      listening: closed,
      thinking: closed,
      answer: closed,
      question: closed,
      speaking: closed,
      silent: closed,
      error: closed,
      offline: closed,
    },
  ],
];

describe.each(table)("%s", (_, event, changes) => {
  it.each(Object.keys(states) as Name[])("in %s", (name) => {
    const before = states[name];
    const after = voiceReducer(before, event);
    const expected = changes[name];
    if (expected) expect(after).toEqual(expected);
    // The same object, so nothing is drawn again.
    else expect(after).toBe(before);
  });
});

it("cannot send before a word was heard", () => {
  const empty = voiceReducer(CLOSED, { type: "open" });
  expect(voiceReducer(empty, { type: "send_now" })).toBe(empty);
});

it.each([
  [-1, 0],
  [3, 1],
])("keeps a level of %d within 0 and 1", (level, expected) => {
  const state = voiceReducer(states.listening, { type: "level", level });
  expect(state).toMatchObject({ level: expected });
});
