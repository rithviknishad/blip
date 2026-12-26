import js from "@eslint/js";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import prettier from "eslint-config-prettier";
import i18next from "eslint-plugin-i18next";
import noRelativeImportPaths from "eslint-plugin-no-relative-import-paths";
import playwright from "eslint-plugin-playwright";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";

// In a providers/ folder, because even this list may not live anywhere else.
import vendors from "./src/voice/providers/vendors.json" with { type: "json" };

/* Our own rules --------------------------------------------------------- */

/** One write path: everything outside `src/commands/` uses `dispatch()`. */
const MUTATE = {
  group: ["**/Utils/request/mutate", "**/Utils/request/mutate.ts"],
  message: "Change places and missions with dispatch() from @/commands.",
};
const COMMAND_PARTS = {
  regex: "^@/commands/(dispatch|registry|outbox)",
  message: "Import dispatch() from @/commands.",
};

/** Only an adapter in a `providers/` folder may know which vendor it talks to. */
const VENDORS = vendors.join("|");
const VENDOR_MESSAGE =
  "Only src/**/providers/ may name an AI vendor. Use the interfaces in src/ai/types.ts and src/voice/types.ts.";
const vendorSyntax = [
  `Literal[value=/${VENDORS}/i]`,
  `TemplateElement[value.raw=/${VENDORS}/i]`,
  `JSXText[value=/${VENDORS}/i]`,
  `Identifier[name=/${VENDORS}/i]`,
].map((selector) => ({ selector, message: VENDOR_MESSAGE }));

const COLOUR = "(#([0-9a-f]{3,4}){1,2}\\b|\\b(rgb|hsl|oklch|lab|lch)a?\\()";
const colourSyntax = [
  `Literal[value=/${COLOUR}/i]`,
  `TemplateElement[value.raw=/${COLOUR}/i]`,
].map((selector) => ({
  selector,
  message: "Colours come from docs/design/tokens.css. Use a token.",
}));

/** The import plugin does not look at `export … from`. */
const reExportSyntax = {
  selector:
    ":matches(ExportNamedDeclaration, ExportAllDeclaration)[source.value=/^\\./]",
  message: "Use the absolute path, which starts with @/.",
};

const routeHookSyntax = {
  // Components are shared between routes, and code splitting moves them.
  selector:
    "CallExpression[callee.object.name='Route'][callee.property.name=/^use/]",
  message: "Use the hooks of @tanstack/react-router with `from`.",
};

/* ------------------------------------------------------------------------ */

export default defineConfig([
  globalIgnores([
    "dist",
    "dist-mock",
    "coverage",
    "playwright-report",
    "test-results",
    "public",
    "src/routeTree.gen.ts",
  ]),
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  js.configs.recommended,
  ...tsPlugin.configs["flat/recommended"],
  {
    files: ["**/*.{ts,tsx,mts}"],
    rules: {
      "no-undef": "off", // TypeScript checks it
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "inline-type-imports" },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      react,
      "react-hooks": reactHooks,
      "no-relative-import-paths": noRelativeImportPaths,
    },
    settings: { react: { version: "19" } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react/jsx-key": "error",
      "react/jsx-no-target-blank": "error",
      "react/no-danger": "error",
      "no-relative-import-paths/no-relative-import-paths": [
        "error",
        { allowSameFolder: false, rootDir: "src", prefix: "@" },
      ],
      "no-restricted-imports": ["error", { patterns: [MUTATE, COMMAND_PARTS] }],
      "no-restricted-syntax": [
        "error",
        ...vendorSyntax,
        ...colourSyntax,
        routeHookSyntax,
        reExportSyntax,
      ],
    },
  },
  {
    // The JSON of public/locale is outside src, so it cannot use the alias.
    files: ["src/i18next.d.ts"],
    rules: { "no-relative-import-paths/no-relative-import-paths": "off" },
  },
  {
    files: ["src/commands/**"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["src/**/providers/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...colourSyntax,
        routeHookSyntax,
        reExportSyntax,
      ],
    },
  },
  {
    // Every text on screen comes from public/locale.
    files: ["src/**/*.tsx"],
    ignores: ["src/**/*.test.tsx"],
    plugins: { i18next },
    rules: {
      "i18next/no-literal-string": [
        "error",
        {
          mode: "jsx-only",
          "jsx-attributes": {
            include: [
              "^aria-(label|description|valuetext|roledescription)$",
              "^(alt|title|label|text|placeholder|description)$",
            ],
          },
          "should-validate-template": true,
        },
      ],
    },
  },
  {
    files: ["tests/**/*.ts"],
    ignores: ["tests/lint/**"],
    ...playwright.configs["flat/recommended"],
    rules: {
      ...playwright.configs["flat/recommended"].rules,
      "playwright/no-wait-for-timeout": "error",
      "playwright/no-raw-locators": "off",
      "playwright/expect-expect": [
        "error",
        { assertFunctionPatterns: ["^expect"] },
      ],
    },
  },
  prettier,
]);
