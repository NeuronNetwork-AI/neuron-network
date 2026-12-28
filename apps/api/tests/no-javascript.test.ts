import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "../../..");
const ALLOWED: Readonly<Record<string, string>> = {
  "apps/site/": "the site's pages load these files as they are, with no build step",
  "tests/site/": "the site's tests and their helpers change together with the site's pages",
  "packages/lane-client/examples/first-question.cjs": "the docs page shows this file, and a reader runs it in a folder of their own",
  "packages/agent-plugin/index.cjs": "people's assistant settings name this path, and it only loads the built plugin",
  "packages/model/scripts/run-chain.cjs": "a link to run-chain.ts, because the site's docs show this command",
  "packages/model/scripts/story-check.cjs": "a link to story-check.ts, because the site's docs show this command",
};

const isJavaScript = (file: string) => /\.(cjs|mjs|js|jsx)$/i.test(file);
const covers = (entry: string, file: string) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry);
const refused = (files: string[]) => files.filter((file) => isJavaScript(file) && !Object.keys(ALLOWED).some((entry) => covers(entry, file)));
const isThere = (file: string) => fs.lstatSync(path.join(ROOT, file), { throwIfNoEntry: false }) !== undefined;
const repoFiles = () => execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 << 20 }).split("\0").filter((file) => file && isThere(file));

test("new code is TypeScript: no JavaScript file outside the allowed list", () => {
  const files = repoFiles();

  assert.ok(files.includes("apps/api/server.ts"));
  assert.deepEqual(refused(files), []);
});

test("every entry of the allowed list still allows a JavaScript file, and the two old commands are links to TypeScript", () => {
  const files = repoFiles().filter(isJavaScript);

  assert.deepEqual(Object.keys(ALLOWED).filter((entry) => !files.some((file) => covers(entry, file))), []);
  for (const name of ["run-chain", "story-check"]) assert.equal(fs.readlinkSync(path.join(ROOT, `packages/model/scripts/${name}.cjs`)), `${name}.ts`);
});

test("a JavaScript file is refused by any of its endings, also beside an allowed one", () => {
  const planted = ["new.cjs", "apps/api/a.test.cjs", "scripts/a.mjs", "apps/new/a.js", "apps/new/a.jsx", "apps/new/A.JS", "apps/sitemap/a.js", "packages/lane-client/examples/second.cjs"];
  const fine = ["a.ts", "a.mts", "a.cts", "a.tsx", "a.json", "apps/site/chrome.js", "tests/site/parse-html.cjs"];

  assert.deepEqual(refused([...planted, ...fine]), planted);
});
