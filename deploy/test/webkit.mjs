// The browser part of deploy/check.sh. Opens the page in WebKit, signs in on the API's
// origin, and waits for the map from the tile server's origin. Prints one PASS or FAIL line
// for each check. Exits 1 if any check fails.
//
// Environment: WEB_URL, API_URL, TILES_URL, BLIP_CHECK_USERNAME, BLIP_CHECK_PASSWORD,
// FRONTEND_DIR (the frontend folder, whose @playwright/test is used). The password is never
// printed.
import { createRequire } from "node:module";
import { join } from "node:path";

const env = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const { webkit } = createRequire(
  join(env("FRONTEND_DIR"), "package.json"),
)("@playwright/test");

const web = new URL(env("WEB_URL")).origin;
const api = new URL(env("API_URL")).origin;
const tiles = new URL(env("TILES_URL")).origin;

const results = [];
const pass = (text) => {
  results.push(true);
  console.log(`PASS ${text}`);
};
const fail = (text) => {
  results.push(false);
  console.log(`FAIL ${text}`);
};

const browser = await webkit.launch();
const context = await browser.newContext({ locale: "en-US" });
const page = await context.newPage();

const problems = [];
page.on("console", (message) => {
  if (message.type() === "error") problems.push(`console: ${message.text()}`);
});
page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
page.on("requestfailed", (request) => {
  if (!request.url().startsWith(api) && !request.url().startsWith(tiles))
    problems.push(`request failed: ${new URL(request.url()).origin}`);
});
await page.addInitScript(() => {
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (event) =>
    window.__csp.push(
      `${event.violatedDirective} ${event.blockedURI} at ${event.sourceFile}:${event.lineNumber}`,
    ),
  );
});

const tileResponses = [];
const loginResponses = [];
const apiTraffic = [];
// At the context, so that answers the service worker gives are seen too.
context.on("response", (response) => {
  const url = new URL(response.url());
  if (url.origin === tiles) tileResponses.push(response.status());
  if (url.origin === api) apiTraffic.push(`${response.request().method()} ${url.pathname} ${response.status()}`);
  if (url.origin === api && url.pathname === "/api/v1/auth/login/")
    loginResponses.push(response.status());
});

try {
  await page.goto(env("WEB_URL"));
  // waitFor throws when the time is up. (The test's expect does not, outside a test run.)
  await page.getByRole("button", { name: "Sign in" }).waitFor({ state: "visible", timeout: 20_000 });
  pass("the page starts in WebKit and shows the sign-in screen");

  await page.getByLabel("Username").fill(env("BLIP_CHECK_USERNAME"));
  await page.getByLabel("Password").fill(env("BLIP_CHECK_PASSWORD"));
  await page.getByRole("button", { name: "Sign in" }).click();
  // The sign-in form leaves the screen only when the sign-in worked.
  await page.getByLabel("Username").waitFor({ state: "hidden", timeout: 20_000 });
  if ((await page.getByText("don't match").count()) > 0) throw new Error("the sign-in was refused");
  // The browser does not always report the sign-in request (a service worker may send it),
  // so deploy/check.sh reads the API's own log for the 200 of the sign-in.
  pass("the page leaves the sign-in screen");

  await page.locator(".maplibregl-canvas").waitFor({ state: "attached", timeout: 30_000 });
  for (let i = 0; i < 60 && !tileResponses.some((s) => s === 200 || s === 206); i++)
    await page.waitForTimeout(500);
  if (!tileResponses.some((s) => s === 200 || s === 206))
    throw new Error("no tile came from the map server");
  pass(`shows the map, with tiles from another origin (${tiles})`);

  const violations = await page.evaluate(() => window.__csp);
  if (violations.length === 0) pass("no Content-Security-Policy violation");
  else fail(`Content-Security-Policy violations: ${violations.join("; ")}`);

  if (problems.length === 0) pass("no error in the console");
  else fail(`errors: ${problems.join(" | ")}`);
} catch (error) {
  fail(`${error.message.split("\n")[0]}`);
  if (problems.length) console.log(`FAIL errors so far: ${problems.join(" | ")}`);
} finally {
  await browser.close();
}
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1);
