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
  listening: {
    type: "listening",
    words: "Post the parcel",
    level: 0.4,
    grip: "hold",
    on: true,
    full: false,
  },
  thinking: { type: "thinking", words: "Post the parcel" },
  answer: { type: "answer", line: "On the map." },
  question: { type: "question", line: "Delete it?", answers },
  speaking: { type: "speaking", line: "On the map." },
  silent: { type: "silent", early: false },
  error: { type: "error", code: "provider" },
  offline: { type: "offline" },
} as const satisfies Record<string, VoiceState>;
type Name = keyof typeof states;
type VoiceOutcome = Extract<VoiceEvent, { type: "outcome" }>["outcome"];

const done = (reply: string): VoiceOutcome => ({
  type: "done",
  reply,
  mission_id: null,
  batch: null,
});
const outcome = (value: VoiceOutcome, aloud?: boolean): VoiceEvent => ({
  type: "outcome",
  outcome: value,
  aloud,
});
const failedBecause = (
  reason: "offline" | "limit" | "unavailable" | "commands",
) => outcome({ type: "failed", reason, error: null, undo: null });

const fresh = {
  type: "listening",
  words: "",
  level: 0,
  grip: "hold",
  on: false,
  full: false,
};
const thinking = { type: "thinking", words: "And then" };
const closed = { type: "closed" };
const offline = { type: "offline" };
const denied = { type: "error", code: "permission_denied" };

/** Every event, with each state that it changes. In all others it does nothing. */
const table: [string, VoiceEvent, Partial<Record<Name, object>>][] = [
  [
    "open",
    { type: "open", grip: "hold" },
    Object.fromEntries(
      (Object.keys(states) as Name[]).map((name) => [name, fresh]),
    ),
  ],
  ["on", { type: "on" }, { listening: { ...states.listening, on: true } }],
  [
    "grip",
    { type: "grip", grip: "drop" },
    { listening: { ...states.listening, grip: "drop" } },
  ],
  [
    "partial",
    { type: "partial", words: "And then" },
    { listening: { ...states.listening, words: "And then" }, thinking },
  ],
  [
    "level",
    { type: "level", level: 0.7 },
    { listening: { ...states.listening, level: 0.7 } },
  ],
  [
    "full",
    { type: "full" },
    { listening: { ...states.listening, level: 0, full: true } },
  ],
  [
    "sent",
    { type: "sent", words: "And then" },
    Object.fromEntries(
      (Object.keys(states) as Name[]).map((name) => [name, thinking]),
    ),
  ],
  [
    "nothing",
    { type: "nothing", early: true },
    Object.fromEntries(
      (Object.keys(states) as Name[]).map((name) => [
        name,
        { type: "silent", early: true },
      ]),
    ),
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
  ["outcome: done, nothing to say", outcome(done("")), { thinking: closed }],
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
  ["outcome: declined", outcome({ type: "declined" }), { thinking: closed }],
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
  [
    "failed",
    { type: "failed", code: "permission_denied" },
    {
      listening: denied,
      thinking: denied,
      answer: denied,
      question: denied,
      speaking: denied,
      silent: denied,
      error: denied,
      offline: denied,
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
      silent: offline,
      error: offline,
      offline: offline,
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

it("hears no more when it is full", () => {
  const full = voiceReducer(states.listening, { type: "full" });
  expect(voiceReducer(full, { type: "level", level: 0.7 })).toBe(full);
  // The final text still comes.
  const words = "Post the parcel.";
  expect(voiceReducer(full, { type: "partial", words })).toMatchObject({
    words,
  });
});

it.each([
  [-1, 0],
  [3, 1],
])("keeps a level of %d within 0 and 1", (level, expected) => {
  const state = voiceReducer(states.listening, { type: "level", level });
  expect(state).toMatchObject({ level: expected });
});
