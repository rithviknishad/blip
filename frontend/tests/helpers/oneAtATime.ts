import { readlinkSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** A link that points to the number of the process. It is made in one step. */
const LOCK = join(tmpdir(), "blip-browser-tests.lock");

function holder(): number | null {
  try {
    return Number(readlinkSync(LOCK)) || null;
  } catch {
    return null;
  }
}

function runs(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Several worktrees may be checked at once on one computer. Two browser runs
 * together make each other miss their time limits, so a run waits for the one
 * before it. A lock that was left behind by a dead run does not count.
 */
export default async function oneAtATime() {
  for (let told = false; ;) {
    try {
      symlinkSync(String(process.pid), LOCK);
      break;
    } catch {
      const pid = holder();
      if (pid !== null && !runs(pid)) rmSync(LOCK, { force: true });
      if (!told) console.log("Waiting for another browser run to finish.");
      told = true;
      await sleep(300 + Math.random() * 300);
    }
  }
  return () => {
    if (holder() === process.pid) rmSync(LOCK, { force: true });
  };
}
