/**
 * Connects the real Claude Code, with settings of its own that are thrown away. By hand:
 *
 *     mcp/scripts/check-real.sh claude-code.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const { BLIP_API, BLIP_MCP, BLIP_USERNAME, BLIP_PASSWORD } = process.env;
const root = path.join(import.meta.dirname, "../..");

const api = (route, body, token) =>
  new Promise((resolve, reject) => {
    const outgoing = request(new URL(`/api/v1/${route}`, BLIP_API), {
      method: "POST",
      headers: {
        Host: "blip-api",
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
    outgoing.on("error", reject).on("response", async (incoming) => {
      resolve(JSON.parse((await incoming.toArray()).join("")));
    });
    outgoing.end(JSON.stringify(body));
  });

const { access } = await api("auth/login/", {
  username: BLIP_USERNAME,
  password: BLIP_PASSWORD,
});
const { token: key } = await api("user/token/", { name: "Laptop" }, access);

const home = mkdtempSync(path.join(tmpdir(), "blip-claude-code-"));
const claude = (...args) =>
  execFileSync("claude", args, {
    cwd: home,
    encoding: "utf8",
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: home,
      BLIP_URL: BLIP_MCP,
      BLIP_TOKEN: key,
    },
  });
const show = (text) =>
  console.log(text.trim().replaceAll(key, "<key>").replaceAll(home, "<home>"));

try {
  show(claude("--version"));
  // The line that the app shows.
  const add = ["mcp", "add", "--transport", "http"];
  const header = (value) => ["--header", `Authorization: Bearer ${value}`];
  claude(...add, "blip", `${BLIP_MCP}/mcp`, ...header(key));
  claude(...add, "wrong", `${BLIP_MCP}/mcp`, ...header(`${key.slice(0, -1)}!`));
  const list = claude("mcp", "list");
  show(list);
  assert.match(list, /^blip: .*Connected/m);
  assert.doesNotMatch(list, /^wrong: .*Connected/m);
  claude("mcp", "remove", "blip");
  claude("mcp", "remove", "wrong");

  claude("plugin", "marketplace", "add", root);
  show(claude("plugin", "install", "blip@blip"));
  const plugin = claude("mcp", "list");
  show(plugin);
  assert.match(plugin, /^plugin:blip:blip: .*Connected/m);
} finally {
  rmSync(home, { recursive: true, force: true });
}
