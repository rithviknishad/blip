/** `node docs/evidence/phase-2/2c-pictures.mjs`: the card of a plan, beside its mockup. */
import { pictures } from "./pictures.mjs";

/** "I'm running late, move everything", with one move that the post office is closed for. */
const showPlan = (page) =>
  page.evaluate(async () => {
    const id = (n) => `20000000-0000-4000-8000-00000000000${n}`;
    const day = (window_start, window_end) => [
      { date: "2026-12-28", window_start, window_end },
    ];
    const { react, dom } = window.lab;
    const { OpenPlanCard } = await import("/src/ai/replan/ReplanCard.tsx");
    const { confirmPlan } = await import("/src/ai/replan/confirmPlan.ts");
    const { dispatchBatch } = await import("/src/commands/index.ts");
    const { joinWorld } = await import("/src/world/joinWorld.ts");
    const { queries } = await import("/src/Utils/request/queries.ts");
    const { queryClient } = await import("/src/Utils/request/queryClient.ts");
    const get = (name) => queryClient.getQueryData(queries[name]().queryKey);
    const world = joinWorld({
      missions: get("missions"),
      places: get("places"),
      events: get("events"),
      now: new Date(),
      timezone: get("me").timezone,
      position: null,
    });
    const box = document.body.appendChild(document.createElement("div"));
    dom.createRoot(box).render(react.createElement(OpenPlanCard));
    window.lab.answer = dispatchBatch(
      [
        {
          name: "set_days",
          args: { mission_id: id(1), days: day("07:10", "07:40") },
        },
        {
          name: "set_days",
          args: { mission_id: id(2), days: day("09:30", "13:30") },
        },
        {
          name: "update_mission",
          args: {
            mission_id: id(4),
            starts_on: "2026-12-28",
            window_start: "17:30",
            window_end: "18:30",
          },
        },
      ],
      { source: "voice", confirm: confirmPlan(world) },
    );
  });

/** Many days, and a title of two lines. */
const showWeek = (page) =>
  page.evaluate(async () => {
    const { react, dom } = window.lab;
    const { OpenPlanCard } = await import("/src/ai/replan/ReplanCard.tsx");
    const { planAtom } = await import("/src/ai/replan/confirmPlan.ts");
    const { effectsOf } = await import("/src/ai/replan/effects.ts");
    const { sampleWorldAt } = await import("/src/ai/testWorld.ts");
    const source = await (await fetch("/src/ai/replan/ReplanCard.tsx")).text();
    const jotai = await import(
      /"([^"]*\/deps\/jotai\.js[^"]*)"/.exec(source)[1]
    );
    const box = document.body.appendChild(document.createElement("div"));
    dom.createRoot(box).render(react.createElement(OpenPlanCard));
    const later = (date, window_start) => ({
      date,
      window_start,
      window_end: null,
      cancelled: false,
    });
    const id = (n) => `20000000-0000-4000-8000-00000000000${n}`;
    const world = sampleWorldAt("2026-12-28T06:20");
    world.missions.find((mission) => mission.id === id(2)).title =
      "Open the market stall with the whole family and the new awning";
    const dates = ["2026-12-28", "2026-12-30", "2026-12-31", "2027-01-01"];
    const effects = effectsOf(
      [id(1), id(2)].map((mission_id, n) => ({
        name: "set_days",
        args: {
          mission_id,
          days: dates.map((date) => later(date, `1${n}:15`)),
        },
      })),
      world,
    );
    jotai.getDefaultStore().set(planAtom, { effects, answer: () => undefined });
  });

await pictures("2c", async ({ open, mockup, check, sheet }) => {
  for (const size of ["phone", "desktop"]) {
    const list = [];
    for (const theme of ["day", "night"]) {
      const page = await open(size, theme);
      await showPlan(page);
      await page.getByRole("region", { name: "Change 3 missions?" }).waitFor();
      await check(`plan, ${size}, ${theme}`, page);
      list.push({ name: `app, ${theme}`, data: await page.screenshot() });
      await page.close();
    }
    if (size === "phone") {
      const page = await open(size, "night");
      await showWeek(page);
      await page.getByRole("region", { name: "Change 2 missions?" }).waitFor();
      await check("a long plan, phone", page);
      const data = await page.screenshot();
      list.push({ name: "app, a longer plan", data });
      await page.close();
    }
    const data = await mockup("command-bar", "confirm-many", size);
    list.push({ name: "mockup", data });
    if (size === "phone") await sheet("phone.jpg", list, 4, 390);
    else await sheet("desktop.jpg", list, 1, 1100);
  }
});
