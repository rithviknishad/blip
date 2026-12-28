import path from "node:path";
import { defineConfig } from "vitest/config";

const at = (file: string) => path.resolve(import.meta.dirname, file);

export default defineConfig({
  resolve: {
    // The same as `paths` in tsconfig.json, which the build reads. The first match wins.
    alias: [
      { find: "@/Utils/request/query", replacement: at("src/query.ts") },
      { find: /^@\//, replacement: `${at("../frontend/src")}/` },
      { find: /^@contracts\//, replacement: `${at("../docs/contracts")}/` },
    ],
    dedupe: ["@tanstack/react-query", "msw", "zod"],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["../frontend/src/mocks/fixedDay.ts"],
  },
});
