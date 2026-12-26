// A port that depends only on where this checkout lives, so two worktrees can
// run their dev servers and tests at the same time. 21000 to 40999 stays clear
// of the ports the system hands out by itself.
import { createHash } from "node:crypto";
import { dirname } from "node:path";

const root = dirname(import.meta.dirname);

/** 0: dev server, 1: build with the mock server, 2: build with a real one. */
export function worktreePort(slot: 0 | 1 | 2) {
  const base = process.env.BLIP_WEB_PORT;
  if (base) return Number(base) + slot;
  const hash = createHash("sha256").update(root).digest().readUInt32BE(0);
  return 21000 + (hash % 5000) * 4 + slot;
}
