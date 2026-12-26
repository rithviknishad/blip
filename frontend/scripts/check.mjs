/**
 * Everything that must pass, with independent parts at the same time:
 *
 *     lint | typecheck | unit tests | contracts | build | mock build → e2e
 *
 * Prints the full output of each part that fails and of the e2e run.
 */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const started = Date.now();
const seconds = (from) => `${((Date.now() - from) / 1000).toFixed(1)}s`;

/** Texts that exist only in the mock server. */
const MOCK_MARKS = ["mock-access.", "blip.mock."];

function npm(script, { show = false } = {}) {
  const from = Date.now();
  return new Promise((resolve) => {
    let output = "";
    const child = spawn("npm", ["run", "--silent", script], {
      cwd: root,
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: undefined },
    });
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    child.on("close", (code) => {
      const ok = code === 0;
      console.log(`${ok ? "ok  " : "FAIL"} ${script} ${seconds(from)}`);
      if (!ok || show) console.log(output.trimEnd());
      resolve(ok);
    });
  });
}

/** The mock server must not reach a real deployment. */
function withoutMock() {
  const dir = join(root, "dist");
  const found = readdirSync(dir, { recursive: true })
    .filter((name) => /\.(js|html)$/.test(name))
    .filter((name) => {
      const text = readFileSync(join(dir, name), "utf8");
      return MOCK_MARKS.some((mark) => text.includes(mark));
    });
  const ok = found.length === 0;
  console.log(`${ok ? "ok  " : "FAIL"} no mock server in dist ${found.join()}`);
  return ok;
}

const build = async () => (await npm("build")) && withoutMock();

const results = await Promise.all([
  npm("lint"),
  npm("typecheck"),
  npm("test"),
  npm("contracts:check"),
  // `real` needs dist too, so both builds come before e2e.
  Promise.all([build(), npm("build:mock")]).then(
    async (built) => built.every(Boolean) && npm("e2e", { show: true }),
  ),
]);

const ok = results.every(Boolean);
console.log(
  `\n${ok ? "All checks passed" : "Checks failed"} in ${seconds(started)}`,
);
process.exit(ok ? 0 : 1);
