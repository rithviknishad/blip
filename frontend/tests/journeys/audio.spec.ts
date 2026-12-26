import { expect, test } from "@playwright/test";

/** What `tests/pages/audio.html` puts on its window. */
interface Heard {
  chunks: Int16Array[];
  levels: number[];
  tracks: MediaStreamTrack[];
  microphone: { sampleRate: number; close: () => void } | null;
  openAt: number;
  firstAt?: number;
}
type AudioPage = Window & { heard: Heard };

// Only Chromium can stand in for a microphone, with a beep now and then. So this
// runs in Chromium on both projects.
test.use({
  browserName: "chromium",
  channel: "chromium",
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream"] },
});

test("sound comes from the microphone until it is closed", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  const response = await page.goto("/tests/pages/audio.html");
  // The audio thread loads its code under the policy of the deployment.
  expect(response?.headers()["content-security-policy"]).toContain(
    "default-src 'self'",
  );
  await page.getByRole("button", { name: "Listen" }).click();
  // Long enough for a beep.
  await page.waitForFunction(() => {
    const { chunks } = (window as unknown as AudioPage).heard;
    return chunks.length >= 15;
  });
  const heard = await page.evaluate(() => {
    const { chunks, levels, microphone, tracks, openAt, firstAt } = (
      window as unknown as AudioPage
    ).heard;
    return {
      sampleRate: microphone?.sampleRate,
      lengths: [...new Set(chunks.map(({ length }) => length))],
      loudest: Math.max(...chunks.flatMap((chunk) => [...chunk])),
      level: Math.max(...levels),
      live: tracks.map(({ readyState }) => readyState),
      wait: firstAt! - openAt,
    };
  });
  expect(heard.sampleRate).toBe(16_000);
  expect(heard.lengths).toEqual([1_600]);
  expect(heard.loudest).toBeGreaterThan(300);
  expect(heard.level).toBeGreaterThan(0.05);
  expect(heard.level).toBeLessThanOrEqual(1);
  expect(heard.wait).toBeLessThan(500);
  expect(heard.live).toEqual(["live"]);

  const after = await page.evaluate(async () => {
    const { heard } = window as unknown as AudioPage;
    heard.microphone?.close();
    const count = heard.chunks.length;
    await new Promise((resolve) => setTimeout(resolve, 400));
    return {
      live: heard.tracks.map(({ readyState }) => readyState),
      more: heard.chunks.length - count,
    };
  });
  expect(after).toEqual({ live: ["ended"], more: 0 });
  expect(errors).toEqual([]);
});
