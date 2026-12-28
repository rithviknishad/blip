import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import sampleWorld from "../../../docs/contracts/sample-world.json" with { type: "json" };

/** All but `empty` have the sample world, for one journey each. */
type Account = "empty" | "sample" | "together" | "chapter";
const USERNAMES = {
  empty: "BLIP_E2E_USERNAME",
  sample: "BLIP_E2E_SAMPLE_USERNAME",
  together: "BLIP_E2E_TOGETHER_USERNAME",
  chapter: "BLIP_E2E_CHAPTER_USERNAME",
} as const;

/**
 * The mock server takes any name and password. The accounts are those of
 * `make check-e2e-real`. The default has no places.
 */
export function credentials({ project }: TestInfo, account: Account = "empty") {
  if (project.name !== "real") return { username: "player", password: "mock" };
  const username = process.env[USERNAMES[account]];
  const password = process.env.BLIP_E2E_PASSWORD;
  if (!username || !password)
    throw new Error("Set BLIP_E2E_USERNAME and BLIP_E2E_PASSWORD.");
  return { username, password };
}

/** The sounds of the app are played, but not on the speakers of this computer. */
const muteSpeakers = (page: Page) =>
  page.addInitScript(() => {
    type Connect = (this: AudioNode, to: AudioNode) => AudioNode;
    const connect = AudioNode.prototype.connect as Connect;
    const muted: Connect = function (to) {
      if (!(to instanceof AudioDestinationNode)) return connect.call(this, to);
      const silent = this.context.createGain();
      silent.gain.value = 0;
      connect.call(silent, to);
      return connect.call(this, silent);
    };
    AudioNode.prototype.connect = muted as typeof AudioNode.prototype.connect;
  });

export async function signIn(
  page: Page,
  info: TestInfo,
  account: Account = "empty",
) {
  const { username, password } = credentials(info, account);
  await muteSpeakers(page);
  // The page goes on to the sign-in by itself, and Safari's engine then takes
  // waiting for the first address to load for an error.
  await page.goto("/", { waitUntil: "commit" });
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // While it works the button has other words, the page has the heading of the
  // map, and the address changes before the screen does. The field stays until
  // the sign-in page is really gone.
  await expect(page.getByLabel("Username")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Blip" })).toBeAttached();
}

/** From the map to the place book, the way a user goes. */
export async function openPlaces(page: Page) {
  // The board of a wide screen has the way to the settings itself.
  if ((page.viewportSize()?.width ?? 0) < 1024)
    await page.getByRole("link", { name: "All missions" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Places", exact: true }).click();
}

/**
 * Stops the clock at a local time of the sample world. At 6:20 on Monday the
 * ferry leaves in 20 minutes. Call it before the first `goto`.
 */
export async function setSampleTime(page: Page, local = "2026-12-28T06:20") {
  await page.clock.setFixedTime(new Date(`${local}:00+05:30`));
}

/** Puts the device where the sample world's user stands, with permission. */
export async function standInSampleWorld(page: Page) {
  const { latitude, longitude } = sampleWorld.position;
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude, longitude, accuracy: 12 });
}

/** Acts as if the private network is off. Only for the mock server. */
export async function setServerDown(page: Page, down: boolean) {
  await page.evaluate(
    (value) => sessionStorage.setItem("blip.mock.down", value),
    down ? "1" : "",
  );
}

/** No known accessibility problem, and nothing wider than the screen. */
export async function expectAccessible(page: Page) {
  // The controls fade after 6 seconds without a touch, and a slow machine may
  // still be measuring then.
  const awake = await page.evaluate(() => {
    const touch = () => window.dispatchEvent(new Event("pointerdown"));
    touch();
    return window.setInterval(touch, 1000);
  });
  // Colours are measured wrongly while something fades. A part that was only
  // just added starts to fade a moment later, so the page must stay still for
  // ten frames.
  await page.evaluate(async () => {
    for (let still = 0; still < 10; still++) {
      const moving = document
        .getAnimations()
        .filter(
          ({ effect, playState }) =>
            playState === "running" &&
            effect?.getComputedTiming().iterations !== Infinity,
        );
      if (moving.length) still = 0;
      await Promise.all(
        moving.map(({ finished }) => finished.catch(() => undefined)),
      );
      await new Promise(requestAnimationFrame);
    }
  });
  const { violations } = await new AxeBuilder({ page })
    // Base UI's invisible focus traps. In Safari they are nameless buttons on
    // purpose, or VoiceOver would walk out of an open dialog. They pass the
    // focus on at once, so nobody ever hears them.
    .exclude("[data-base-ui-focus-guard]")
    // Otherwise it opens a page of its own for a moment, and ours is in the background,
    // where notices stop their clock. That page is only for frames of other origins.
    .setLegacyMode()
    .analyze();
  await page.evaluate((timer) => window.clearInterval(timer), awake);
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ html, failureSummary }) => [html, failureSummary]),
    })),
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * Notes what the page logs as an error or a warning, except what `allowed`
 * names. Call the returned check at the end of a journey: it fails on anything
 * that was logged.
 */
export function quietConsole(page: Page, allowed: RegExp[] = []) {
  const logged: string[] = [];
  const busy = [
    // Vite preloads only what it imports in the same moment, so this sentence of
    // Safari's engine can only mean that the machine was busy.
    /preloaded using link preload but not used within/,
    // Chrome reads its own picture of the map back when there is no graphics card, as
    // at GitHub, and then its driver says this. Neither the app nor MapLibre does.
    /GL Driver Message \(OpenGL, Performance, .*GPU stall due to ReadPixels/,
    // Safari's engine, when a page is left or loaded again while it keeps a file. Only a
    // page that is gone has a context that is stopped.
    /Cache API operation failed: Context is stopped/,
  ];
  page.on("console", (message) => {
    const text = `${message.type()}: ${message.text()}`;
    if (
      (message.type() === "error" || message.type() === "warning") &&
      ![...allowed, ...busy].some((pattern) => pattern.test(text))
    )
      logged.push(text);
  });
  page.on("pageerror", (error) => logged.push(`uncaught: ${error.message}`));
  // A page that is left while its map still starts, or while it loads a part of the app,
  // takes that with it, and Safari's engine logs it. On a page that stays, it is an error
  // like any other.
  const cutOff =
    /Worker failed to load\. Check that the worker URL is correct|Importing a module script failed/;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame())
      while (cutOff.test(logged.at(-1) ?? "")) logged.pop();
  });
  return () => expect(logged, "console output").toEqual([]);
}

/** The map's markers, which have no name, so they are found by class. */
export const markers = (page: Page): Locator => page.locator(".mk-wrap");

/** Waits until the map has stopped changing, and returns its picture. */
export async function settledMap(page: Page) {
  const map = page.getByRole("region", { name: "Map" });
  return settled(() => map.screenshot());
}

/** A picture that has stopped changing. A slow machine shows a frame late. */
export async function settled(take: () => Promise<Buffer>) {
  let previous = await take();
  await expect
    .poll(
      async () => {
        const next = await take();
        const same = next.equals(previous);
        previous = next;
        return same;
      },
      { intervals: [300], timeout: 15_000 },
    )
    .toBe(true);
  return previous;
}

/**
 * The share of a picture that looks different in another one, from 0 to 1. Two
 * pictures of the same map are never the same byte by byte: the edge of a letter
 * can come out a little lighter.
 */
export async function shareChanged(page: Page, before: Buffer, after: Buffer) {
  return page.evaluate(
    async ([one, two]) => {
      const pixels = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes]));
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const a = await pixels(one);
      const b = await pixels(two);
      if (a.length !== b.length) return 1;
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        const far = [0, 1, 2].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 24);
        if (far) changed++;
      }
      return changed / (a.length / 4);
    },
    [before.toString("base64"), after.toString("base64")] as const,
  );
}

/**
 * How much of the map itself has about this colour, in pixels of a screen of normal
 * sharpness. What is drawn inside the map, such as the line to a mission, has no
 * element of its own. Everything that lies over the map is left out.
 */
export async function mapPixels(page: Page, colour: string) {
  const picture = await page.screenshot({
    style:
      ".mk-wrap, .wp, .edge, .me, .top, .bottom, .side, .board, .sheet, [data-sonner-toaster] { visibility: hidden !important }",
  });
  return page.evaluate(
    async ([base64, hex]) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const want = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
      let found = 0;
      for (let i = 0; i < data.length; i += 4)
        if (want.every((value, c) => Math.abs(data[i + c]! - value) < 25))
          found++;
      return found / devicePixelRatio ** 2;
    },
    [picture.toString("base64"), colour] as const,
  );
}

/** Time in which nothing should happen, or that a finger takes. */
export const pass = (page: Page, ms: number) =>
  page.evaluate(
    (time) => new Promise((resolve) => setTimeout(resolve, time)),
    ms,
  );

/** Longer than a tap (`TAP_MS` in `pushToTalk.ts`). */
const HOLD_MS = 400;

/** The microphone, in the bar or in the panel that lies over it. */
export const microphone = (page: Page) =>
  page.getByRole("button", { name: "Talk to Blip" });

/** Puts words into my mouth, for the next time that the microphone is open. */
export const say = (page: Page, sentence: string) =>
  page.evaluate(
    (words) => sessionStorage.setItem("blip.mock.voice", words),
    JSON.stringify([sentence]),
  );

/**
 * Holds the microphone, says a sentence and lets go. `shown` is what the panel makes
 * of it, when that is something else.
 */
export async function holdAndSay(page: Page, sentence: string, shown?: string) {
  await say(page, sentence);
  await microphone(page).hover();
  await page.mouse.down();
  const words = sentence.split(" ").length;
  await expect(
    page.getByRole("region", { name: "Talk to Blip" }),
  ).toContainText(shown ?? sentence);
  // One word is quicker than a tap, and words that aren't shown need their time.
  await pass(page, shown ? words * 90 + HOLD_MS : HOLD_MS);
  await page.mouse.up();
}
