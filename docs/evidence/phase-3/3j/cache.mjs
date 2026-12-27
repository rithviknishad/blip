// Does a map file that is kept whole survive what happens to an app on a phone?
//
//     node docs/evidence/phase-3/3j/cache.mjs <folder with map files>
//
// The folder holds world.pmtiles (15 MB), alps.pmtiles (6 MB) and paris.pmtiles (60 MB).
// Two files are kept. Then the page is left, at rest or in the middle of writing the
// third, and later the whole browser is closed and opened. With a profile on the disk,
// as a phone has one. A private session of Safari's engine is different: it forgets its
// caches as soon as no page and no service worker holds them.
import { createReadStream, mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const frontend = resolve(import.meta.dirname, "../../../../frontend");
const engines = createRequire(join(frontend, "package.json"))(
  "@playwright/test",
);
const data = resolve(process.argv[2]);
const server = createServer((request, response) => {
  const file = join(data, request.url.slice(1));
  if (!file.endsWith(".pmtiles"))
    return response
      .writeHead(200, { "Content-Type": "text/html" })
      .end("<!doctype html><title>Empty</title>");
  response.writeHead(200, { "Content-Length": statSync(file).size });
  createReadStream(file).pipe(response);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const url = `http://localhost:${server.address().port}/`;

const write = async (name) => {
  const cache = await caches.open("files");
  await cache.put(name, await fetch(name, { cache: "no-store" }));
};
/** Name and size of each file that can be read. */
const read = async () => {
  const cache = await caches.open("files");
  const found = [];
  for (const key of await cache.keys())
    found.push(
      `${new URL(key.url).pathname.slice(1, -8)} ${(await (await cache.match(key)).blob()).size}`,
    );
  return found.join(", ");
};

for (const name of ["webkit", "chromium"])
  for (const [when, wait] of [
    ["at rest", null],
    ["30 ms into a write", 30],
    ["150 ms into a write", 150],
  ]) {
    const profile = mkdtempSync(join(tmpdir(), "blip-cache-"));
    let context = await engines[name].launchPersistentContext(profile);
    let page = await context.newPage();
    await page.goto(url);
    await page.evaluate(write, "/world.pmtiles");
    await page.evaluate(write, "/alps.pmtiles");
    if (wait !== null) {
      await page.evaluate(`void (${write})("/paris.pmtiles")`);
      await page.waitForTimeout(wait);
    }
    await page.reload();
    const reloaded = await page.evaluate(read);
    await context.close();
    context = await engines[name].launchPersistentContext(profile);
    page = await context.newPage();
    await page.goto(url);
    const reopened = await page.evaluate(read);
    await context.close();
    rmSync(profile, { recursive: true, force: true });
    console.log(`${name}, left ${when}`);
    console.log(`  after a reload:     ${reloaded}`);
    console.log(`  after a new start:  ${reopened}`);
  }
server.close();
