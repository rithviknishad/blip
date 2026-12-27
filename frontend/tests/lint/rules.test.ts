/** Proves that the checks really refuse what they are there to refuse. */
import vendors from "@/voice/providers/vendors.json";
import { ESLint } from "eslint";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// ESLint takes seconds to start, and longer on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const root = join(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: root });

async function rulesBroken(file: string, code: string) {
  const [{ messages }] = await eslint.lintText(code, {
    filePath: join(root, file),
  });
  return messages.map(({ ruleId, fatal, message }) =>
    fatal ? message : ruleId,
  );
}

const MUTATE = `import mutate from "@/Utils/request/mutate";\nexport default mutate;\n`;
const OUTBOX = `import { passThroughOutbox } from "@/commands/outbox";\nexport default passThroughOutbox;\n`;

describe("eslint refuses", () => {
  it.each([
    [
      "a mutation outside commands",
      "src/components/sample.ts",
      MUTATE,
      "no-restricted-imports",
    ],
    [
      "the outbox outside commands",
      "src/components/sample.ts",
      OUTBOX,
      "no-restricted-imports",
    ],
    [
      "a vendor name",
      "src/ai/client.ts",
      `export const url = "https://api.${vendors[0]}.com";\n`,
      "no-restricted-syntax",
    ],
    [
      "a vendor in a variable name",
      "src/voice/a.ts",
      `export const ${vendors[0].toUpperCase()}Voice = 1;\n`,
      "no-restricted-syntax",
    ],
    [
      "a colour",
      "src/components/Sample.tsx",
      `export const Sample = () => <i className="bg-[#ff0000]" />;\n`,
      "no-restricted-syntax",
    ],
    [
      "fixed text",
      "src/components/Sample.tsx",
      `export const Sample = () => <p>Hello there</p>;\n`,
      "i18next/no-literal-string",
    ],
    [
      "fixed text in a label",
      "src/components/Sample.tsx",
      `export const Sample = () => <button aria-label="Close it" />;\n`,
      "i18next/no-literal-string",
    ],
    [
      "a relative parent import",
      "src/components/sample.ts",
      `import { cn } from "../lib/utils";\nexport default cn;\n`,
      "no-relative-import-paths/no-relative-import-paths",
    ],
    [
      "a relative re-export",
      "src/components/sample.ts",
      `export * from "../lib/utils";\n`,
      "no-restricted-syntax",
    ],
  ])("%s", async (_name, file, code, rule) => {
    expect(await rulesBroken(file, code)).toContain(rule);
  });
});

describe("eslint allows", () => {
  it.each([
    ["a mutation in commands", "src/commands/a.ts", MUTATE],
    [
      "a vendor name in providers",
      "src/voice/providers/a.ts",
      `export const url = "https://api.${vendors[0]}.com";\n`,
    ],
  ])("%s", async (_name, file, code) => {
    expect(await rulesBroken(file, code)).toEqual([]);
  });
});

it("no style sheet in src holds a colour of its own", () => {
  const files = globSync("src/**/*.css", { cwd: root });
  expect(files.length).toBeGreaterThan(0);
  for (const file of files)
    expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(
      /#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch|lab|lch)a?\(/i,
    );
});
