/**
 * `node docs/evidence/phase-2/2g-delay.mjs`: how long I wait, from my last word
 * to the marker and to the first sound. The fake talks, and the services answer
 * as slowly as the real ones did (`2a.md`, `S2.md`). So this measures the app,
 * and not the services.
 */
import { pictures } from "./pictures.mjs";

const GARDEN = "10000000-0000-4000-8000-000000000005";
const GALLERY = "10000000-0000-4000-8000-000000000006";
const REPLY =
  "Ladder to the garden, then a poster. The gallery opens at 10 AM.";
const RUNS = 5;
/** Milliseconds. Speaking takes longer for a longer sentence. */
const SLOW = { session: 300, command: 2_000, write: 60, speak: 240, letter: 2 };

const create = (ref, title, place_id) => ({
  name: "create_mission",
  args: { ref, title, kind: "chore", place_id, starts_on: "2026-12-28" },
});
const ANSWER = {
  status: 200,
  body: {
    commands: [
      create("new-1", "Return the ladder", GARDEN),
      create("new-2", "Buy a poster", GALLERY),
    ],
    reply: REPLY,
    question: null,
    options: [],
    mission_id: null,
  },
};

/** Slow services, and a note of when each thing happens. */
function watch(slow) {
  const times = (window.times = {});
  const note = (name) => (times[name] ??= performance.now());
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const answer = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input);
    const isWrite = init?.method === "POST" && url.endsWith("/mission/");
    if (url.includes("voice/session")) await wait(slow.session);
    if (url.includes("ai/command")) {
      note("asked");
      await wait(slow.command);
      note("answered");
    }
    if (isWrite) await wait(slow.write);
    if (url.includes("voice/speak")) {
      note("voice asked");
      const { text } = JSON.parse(init.body);
      await wait(slow.speak + slow.letter * text.length);
    }
    const response = await answer(input, init);
    if (isWrite) times.saved = performance.now();
    return response;
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (times.answered) note("sound");
    return play.call(this);
  };
  const before = document.querySelectorAll(".mk-wrap").length;
  const look = () => {
    const panel = document.querySelector(".voice")?.textContent ?? "";
    if (panel.includes("at the gallery")) note("last word");
    if (panel.includes("Thinking")) note("finished");
    if (document.querySelectorAll(".mk-wrap").length > before) note("marker");
    if (!times.sound || !times.marker) requestAnimationFrame(look);
  };
  look();
}

const median = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];

await pictures("2g", async ({ open, ok }) => {
  const runs = [];
  for (let run = 0; run < RUNS; run++) {
    const page = await open("phone", "day");
    await page.evaluate(
      (answer) => sessionStorage.setItem("blip.mock.ai.command", answer),
      JSON.stringify([ANSWER]),
    );
    await page.evaluate(watch, SLOW);
    await page.evaluate(() =>
      sessionStorage.setItem(
        "blip.mock.voice",
        JSON.stringify([
          "Return the ladder and then buy a poster at the gallery",
        ]),
      ),
    );
    await page.getByRole("button", { name: "Talk to Blip" }).click();
    await page.waitForFunction(() => window.times.sound && window.times.marker);
    runs.push(await page.evaluate(() => window.times));
    await page.close();
  }
  const at = (name) =>
    Math.round(median(runs.map((run) => run[name] - run["last word"])));
  console.log(
    `Services: ${JSON.stringify(SLOW)}, in ms. ${RUNS} runs, median.`,
  );
  console.log("After my last word, in ms:");
  for (const name of [
    "asked",
    "finished",
    "answered",
    "voice asked",
    "saved",
    "marker",
    "sound",
  ])
    console.log(`  ${name.padEnd(12)} ${String(at(name)).padStart(5)}`);
  const oneByOne =
    at("finished") +
    SLOW.command +
    (at("saved") - at("answered")) +
    SLOW.speak +
    SLOW.letter * REPLY.length;
  console.log(`One step after another, the sound would come at ${oneByOne}.`);
  console.log(`Saved: ${oneByOne - at("sound")} ms.`);
  ok("the marker is there before the sound", at("marker") <= at("sound"));
  ok("the sound comes sooner than one by one", at("sound") < oneByOne);
});
