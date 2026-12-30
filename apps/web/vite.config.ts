import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
import { stylesWhileServing } from "./build/devStyles.ts";
import { servePages } from "./build/servePages.ts";
import { OLD_SITE, OUTPUT, pageFiles, PORT, SOURCE } from "./build/places.ts";
import { prerenderWhileBuilding, prerenderWhileServing } from "./build/prerender.ts";
import { inlineStyles } from "./build/inlineStyles.ts";
import { pinScripts } from "./build/pinScripts.ts";
import { writeForReaders } from "./build/readers.ts";
import { sharedHead } from "./build/sharedHead.ts";
import { fontWhileBuilding, fontWhileServing } from "./build/siteFont.ts";

const tooNewForOlderPhones = [
  { object: "URL", property: "canParse", message: "iOS 16 doesn't have it. Use readUrl." },
  { object: "Promise", property: "withResolvers", message: "iOS 16 doesn't have it." },
  { object: "Object", property: "groupBy", message: "iOS 16 doesn't have it." },
  { object: "Map", property: "groupBy", message: "iOS 16 doesn't have it." },
];

const usedByPrivateQuestions = ["@panva/hpke-noble", "hpke", "noble-curves-2", "zod"];

export default defineConfig({
  root: SOURCE,
  publicDir: OLD_SITE,
  resolve: { dedupe: usedByPrivateQuestions },
  plugins: [
    react(),
    servePages(),
    prerenderWhileBuilding(),
    prerenderWhileServing(),
    stylesWhileServing(),
    fontWhileBuilding(),
    fontWhileServing(),
    sharedHead(),
    writeForReaders(),
    inlineStyles(),
    pinScripts(),
  ],
  css: { transformer: "lightningcss", lightningcss: { drafts: { customMedia: true } } },
  build: { outDir: OUTPUT, emptyOutDir: true, rolldownOptions: { input: pageFiles() } },
  server: { host: "127.0.0.1", port: PORT, strictPort: true },
  preview: { host: "127.0.0.1", port: PORT, strictPort: true },
  fmt: { printWidth: 100, ignorePatterns: ["dist/**", "**/*.md"] },
  lint: {
    ignorePatterns: ["dist/**"],
    plugins: ["typescript", "react", "jsx-a11y", "import", "unicorn", "oxc"],
    jsPlugins: ["./rules/noComments.ts"],
    options: { typeAware: true, typeCheck: true },
    rules: {
      "house/no-comments": "error",
      "max-lines": ["error", { max: 150, skipBlankLines: true }],
      "max-lines-per-function": ["error", { max: 30, skipBlankLines: true }],
      "max-params": ["error", { max: 5 }],
      "max-depth": ["error", { max: 3 }],
      "no-nested-ternary": "error",
      "no-restricted-properties": ["error", ...tooNewForOlderPhones],
      "jsx-a11y/autocomplete-valid": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
      "import/no-cycle": "error",
      "react/rules-of-hooks": "error",
      "react/exhaustive-deps": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/consistent-type-imports": "error",
      "typescript/no-floating-promises": "error",
      "typescript/switch-exhaustiveness-check": "error",
    },
    overrides: [
      {
        files: ["**/*.tsx"],
        rules: { "max-lines-per-function": ["error", { max: 60, skipBlankLines: true }] },
      },
      {
        files: ["**/*.test.ts", "**/*.test.tsx"],
        rules: { "max-lines": ["error", { max: 300, skipBlankLines: true }] },
      },
    ],
  },
  test: { root: import.meta.dirname, environment: "jsdom", setupFiles: ["./src/testing/setup.ts"] },
});
