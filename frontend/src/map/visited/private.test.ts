/**
 * Where I was never leaves this device (ADR 0013). The journey `visited.spec.ts`
 * reads every request of a walk. This reads the code: nothing that knows a cell
 * has anything to send or to log with, and nobody else asks for it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const src = join(import.meta.dirname, "../..");
const isCode = (file: string) =>
  /\.tsx?$/.test(file) && !/\.(test|gen)\.tsx?$/.test(file);
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter(isCode)
  .map((file) => ({
    file: relative(src, join(src, file)),
    text: readFileSync(join(src, file), "utf8"),
  }));
const mine = files.filter(({ file }) => file.startsWith("map/visited/"));

describe("what knows where I was", () => {
  it("has nothing to send with, and nothing to log with", () => {
    expect(mine.length).toBeGreaterThan(10);
    const waysOut =
      /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|console|localStorage|sessionStorage|document\.cookie|dispatch|callApi|mutate)\b/;
    const found = mine.filter(({ text }) => waysOut.test(text));
    expect(found.map(({ file }) => file)).toEqual([]);
  });

  it("reads the saved places, and asks the API for nothing", () => {
    const requests = mine.flatMap(({ text }) =>
      Array.from(
        text.matchAll(/from "(@\/Utils\/request\/[^"]+)"/g),
        (m) => m[1],
      ),
    );
    expect(new Set(requests)).toEqual(
      new Set(["@/Utils/request/queries", "@/Utils/request/queryClient"]),
    );
    const { text } = mine.find(({ file }) => file.endsWith("/Visited.tsx"))!;
    expect(text.match(/queryClient\.\w+/g)).toEqual([
      "queryClient.getQueryData",
    ]);
  });

  it("tells another tab only that there is something to read again", () => {
    const messages = mine.flatMap(
      ({ text }) => text.match(/postMessage\(.*?\)/g) ?? [],
    );
    expect(messages).toEqual(["postMessage(null)"]);
  });

  it("is used by the map, the settings and the place list, and nothing else", () => {
    const users = files
      .filter(({ text }) => text.includes('"@/map/visited/'))
      .map(({ file }) => file)
      .filter((file) => !file.startsWith("map/visited/"));
    expect(users.sort()).toEqual([
      "components/Hud/WorldLayer.tsx",
      "components/Place/PlaceList.tsx",
      "components/Settings/SettingsSheet.tsx",
      "routes/_app/settings/visited.tsx",
    ]);
  });
});
