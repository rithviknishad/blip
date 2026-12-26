/**
 * `node docs/evidence/phase-2/2d-pictures.mjs`: every state of the voice panel
 * over the real map, beside its mockup. `state.ts` gets there by events, as in
 * a real conversation.
 */
import { pictures } from "./pictures.mjs";

const LINE = "Ferry's at 6:40. Make it, and the stall unlocks.";
const say = (text) => ({ label: text, tap: { type: "say", text } });
const heard = (words) => [
  { type: "open" },
  { type: "partial", words },
  { type: "level", level: 0.72 },
];
const answered = (outcome, aloud = false) => [
  { type: "open" },
  { type: "final", words: "Post the parcel tomorrow after four" },
  { type: "outcome", outcome, aloud },
];
const reply = (text) => ({
  type: "done",
  reply: text,
  mission_id: null,
  batch: null,
});
const ask = (question, answers) => ({ type: "question", question, answers });

/** The ten states of the mockup, and four that it does not show. */
const STATES = {
  listening: heard("Post the parcel tomorrow after"),
  thinking: answered(null).slice(0, 2),
  draft: answered(reply("On the map.")),
  speaking: answered(reply(LINE), true),
  confirm: answered(
    ask('Delete "Post the parcel"?', [
      { ...say("Yes, delete"), tone: "danger" },
      say("No"),
    ]),
  ),
  "other-language": heard("നാളെ നാലിന് ശേഷം"),
  silent: [{ type: "open" }, { type: "final", words: "" }],
  error: [{ type: "open" }, { type: "failed", code: "provider" }],
  offline: [{ type: "open" }, { type: "failed", code: "network" }],
  "mic-denied": [
    { type: "open" },
    { type: "failed", code: "permission_denied" },
  ],
};
const EXTRA = {
  "nothing said yet": [{ type: "open" }, { type: "level", level: 0.1 }],
  "many words": heard(
    "Post the parcel tomorrow after four, then see the new gallery if it is still open, and on the way back pick up the ladder from the community garden, and tell me when I have to leave for the ferry on Friday",
  ),
  question: answered(
    ask('Where is "Return the ladder"?', [
      say("Community garden, South bridge road"),
      say("Harbour gallery"),
      say("Drop a pin"),
      say("Nowhere special"),
    ]),
  ),
  "long answer": answered(
    reply(
      "Parcel after 4 PM. The gallery closes at 6 PM, so go there first. Friday's ferry is at 7:15 AM, and the stall opens when you are back.",
    ),
  ),
};

/** Mounts the panel where packet 2G puts it: the last part of `.bottom`. */
async function mount(page) {
  await page.evaluate(async () => {
    const { react, dom } = window.lab;
    const { FakeVoice } = await import("/src/components/Voice/FakeVoice.tsx");
    const box = document.createElement("div");
    box.style.display = "contents";
    document.querySelector(".bottom").append(box);
    const place = dom.createRoot(box);
    let shows = 0;
    window.lab.play = (events) =>
      place.render(
        react.createElement(FakeVoice, {
          key: ++shows,
          cues: events.map((event) => ({ at: 0, event })),
        }),
      );
  });
}

/** What only a real browser can say: where the focus goes, and what a tap hits. */
async function behaves(page, ok, size) {
  const play = (events) =>
    page.evaluate((cues) => window.lab.play(cues), events);
  const panel = page.getByRole("region", { name: "Talk to Blip" });
  const tap = (name) => page.getByRole("button", { name }).click();
  const focus = () =>
    page.evaluate(
      () =>
        document.activeElement?.className || document.activeElement?.tagName,
    );
  const field = page.getByRole("textbox", { name: "Tell me what to do" });

  await play([]);
  await panel.waitFor({ state: "detached" });
  await field.fill("Words that were typed");
  await play(heard("Post the parcel"));
  await panel.waitFor();
  ok(
    `the panel takes the place of the bar, ${size}`,
    !(await field.isVisible()),
  );
  ok(`the focus is in the panel, ${size}`, (await focus()).includes("voice"));
  await tap("Stop");
  await panel.waitFor({ state: "detached" });
  ok(
    `Stop: the focus is on the microphone, ${size}`,
    (await focus()).includes("mic"),
  );
  ok(
    `typed words are still there, ${size}`,
    (await field.inputValue()) === "Words that were typed",
  );

  await play(STATES.error);
  await tap("Type instead");
  await panel.waitFor({ state: "detached" });
  ok(
    `Type instead: the focus is in the field, ${size}`,
    (await focus()) === "INPUT",
  );
  await field.fill("");

  await play(STATES.speaking);
  const box = await panel.boundingBox();
  await page.mouse.click(box.x + box.width - 8, box.y + 6);
  await page.getByText("Listening").waitFor();
  ok(`a tap on the edge of the panel interrupts, ${size}`, true);

  // Two places on the map: one right above the panel, one beside the bar's row.
  const hit = (x, y) =>
    page.evaluate(
      ([left, top]) =>
        !!document.elementFromPoint(left, top)?.closest("[data-map-stage]"),
      [x, y],
    );
  const now = await panel.boundingBox();
  ok(
    `right above the panel is the map, ${size}`,
    await hit(now.x + now.width / 2, now.y - 12),
  );
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  ok(`Escape closes, ${size}`, true);
}

const SHEETS = { phone: [5, 300], desktop: [2, 720] };

await pictures("2d", async ({ open, mockup, check, ok, sheet }) => {
  for (const size of ["phone", "desktop"]) {
    const save = (name, list) =>
      sheet(`${size}-${name}.jpg`, list, ...SHEETS[size]);
    /** Every state, with its check and its picture. */
    const all = async (page, states, name) => {
      await mount(page);
      await page.mouse.move(0, 0);
      const list = [];
      for (const [state, events] of Object.entries(states)) {
        await page.evaluate((cues) => window.lab.play(cues), events);
        await page.getByRole("region", { name: "Talk to Blip" }).waitFor();
        await check(`${state}, ${name}`, page);
        list.push({ name: state, data: await page.screenshot() });
      }
      return list;
    };

    for (const theme of ["day", "night"]) {
      const page = await open(size, theme);
      const states = { ...STATES, ...EXTRA };
      await save(theme, await all(page, states, `${size}, ${theme}`));
      if (theme === "night") await behaves(page, ok, size);
      await page.close();
    }

    if (size === "phone") {
      const page = await open(size, "night", { reducedMotion: "reduce" });
      const { listening, thinking, speaking } = STATES;
      const quiet = {
        listening,
        "listening, less loud": [...listening, { type: "level", level: 0.2 }],
        thinking,
        speaking,
      };
      await save("reduced-motion", await all(page, quiet, "reduced motion"));
      await page.close();
    }

    const mockups = [];
    for (const state of Object.keys(STATES))
      mockups.push({
        name: `mockup, ${state}`,
        data: await mockup("voice-overlay", state, size),
      });
    await save("mockup", mockups);
  }
});
