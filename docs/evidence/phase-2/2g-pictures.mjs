/**
 * `node docs/evidence/phase-2/2g-pictures.mjs`: one whole conversation over the
 * real map, picture by picture. The fake says my words, and the answers of the
 * director are written down beforehand. Everything between them is the app.
 */
import { pictures } from "./pictures.mjs";

const GALLERY = "10000000-0000-4000-8000-000000000006";
const GARDEN = "10000000-0000-4000-8000-000000000005";
const FERRY = "20000000-0000-4000-8000-000000000001";
const STALL = "20000000-0000-4000-8000-000000000002";
const PARCEL = "20000000-0000-4000-8000-000000000004";

const answer = (patch) => ({
  status: 200,
  body: {
    commands: [],
    reply: "",
    question: null,
    options: [],
    mission_id: null,
    ...patch,
  },
});
const create = (ref, title, place_id) => ({
  name: "create_mission",
  args: { ref, title, kind: "chore", place_id, starts_on: "2026-12-28" },
});
const move = (mission_id, window_start, window_end) => ({
  name: "update_mission",
  args: { mission_id, window_start, window_end },
});

/** What I say, what the director answers, and what to wait for on the screen. */
const TURNS = [
  {
    say: "Return the ladder and then buy a poster at the gallery",
    answer: {
      commands: [
        create("new-1", "Return the ladder", GARDEN),
        create("new-2", "Buy a poster", GALLERY),
      ],
      reply: "Ladder to the garden, then a poster at the gallery.",
    },
    shows: ["and then buy a poster", "Ladder to the garden"],
  },
  {
    say: "What now",
    answer: { reply: "The ferry. It leaves at 6:40 AM.", mission_id: FERRY },
    shows: ["What now", "The ferry. It leaves"],
  },
  {
    say: "Take the parcel to the post office",
    answer: {
      question: "Which day suits you?",
      options: ["Today", "Tomorrow", "Friday"],
    },
    shows: ["Which day suits you?"],
  },
  {
    say: "നാളെ മതി",
    answer: {
      commands: [move(PARCEL, "16:00", null)],
      reply: "Parcel tomorrow, after 4 PM.",
    },
    shows: ["I hear you.", "Parcel tomorrow"],
  },
  {
    say: "I'm running late move everything",
    answer: {
      commands: [move(STALL, "10:00", "14:00"), move(PARCEL, "17:00", "18:00")],
      reply: "The day starts an hour later.",
    },
    shows: ["Change 2 missions?"],
  },
  { say: "Yes", shows: ["The day starts an hour later."] },
  {
    say: "Delete the parcel",
    answer: {
      commands: [{ name: "delete_mission", args: { mission_id: PARCEL } }],
      reply: "The parcel is gone.",
    },
    shows: ['Delete "Post the parcel"?'],
  },
  { say: "Yes", shows: ["The parcel is gone."] },
];

await pictures("2g", async ({ open, check, sheet }) => {
  for (const size of ["phone", "desktop"]) {
    for (const theme of ["day", "night"]) {
      const page = await open(size, theme);
      const list = [];
      const picture = async (name) => {
        await check(`${name}, ${size}, ${theme}`, page);
        list.push({ name, data: await page.screenshot() });
      };
      await page.getByRole("button", { name: "Talk to Blip" }).click();
      await picture("one tap");
      for (const turn of TURNS) {
        await page.evaluate(
          ([words, next]) => {
            if (next) sessionStorage.setItem("blip.mock.ai.command", next);
            sessionStorage.setItem("blip.mock.voice", words);
          },
          [
            JSON.stringify([turn.say]),
            turn.answer && JSON.stringify([answer(turn.answer)]),
          ],
        );
        for (const text of turn.shows) {
          await page.getByText(text).first().waitFor();
          list.push({ name: text, data: await page.screenshot() });
        }
        await check(`after "${turn.shows.at(-1)}", ${size}, ${theme}`, page);
        list.push({ name: "a moment later", data: await page.screenshot() });
      }
      await sheet(
        `${size}-${theme}.jpg`,
        list,
        size === "phone" ? 7 : 3,
        size === "phone" ? 280 : 640,
      );
      await page.close();
    }
  }
});
