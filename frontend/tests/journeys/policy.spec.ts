import { expect, test } from "@playwright/test";

import { signIn, standInSampleWorld } from "../helpers/app";

/**
 * Every journey runs under the security policy of the deployment. This one also
 * fails when the policy only reports something and the app goes on.
 */
test("no screen does anything that the security policy refuses", async ({
  page,
}, info) => {
  const refused: string[] = [];
  await page.exposeFunction("blipRefused", (text: string) => {
    refused.push(text);
  });
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (event) => {
      const { blipRefused } = window as unknown as {
        blipRefused: (text: string) => void;
      };
      blipRefused(`${event.violatedDirective} ${event.blockedURI}`);
    }),
  );
  await standInSampleWorld(page);
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain(
    "default-src 'self'",
  );
  await signIn(page, info);
  for (const path of ["/", "/missions/new", "/places/new", "/settings"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
    await expect(page.locator("#map canvas, canvas").first()).toBeVisible();
  }
  expect(refused).toEqual([]);
});
