import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { REPLACED } from "./stand-ins/replaced.ts";

const ROOT = path.join(import.meta.dirname, "../../..");
const HOME = "apps/api";
const SOURCE = /\.(cjs|mjs|js|cts|mts|ts|tsx)$/;
const AROUND = new Set(["tests", "scripts", "deploy"]);
const SHARED = new Set(["contract", "http", "signatures", "moderation", "append-log"]);
const PACKAGES = ["packages/lane-client/", "packages/model-client/"];
const SKIPPED = new Set(["node_modules", "target", ".git", "dist", "weights"]);
const GAP = String.raw`(?:\s|\/\*[^*]*\*\/)*`;
const LOADS = new RegExp(String.raw`(?:\b(?:require|require\.resolve|import)${GAP}\(${GAP}|\bfrom${GAP}|\bimport${GAP})["'\x60](\.\.?\/[^"'\x60]+)["'\x60]`, "g");
const CALLS = new RegExp(String.raw`\b(?:require|require\.resolve|import)${GAP}\(${GAP}([^\n]*)`, "g");
const PLAIN = /^(["'`])[^"'`$]*\1\s*\)/;
const RENAMED = /\bcreateRequire\b|=\s*require\s*(?:[;,\n]|$)/;

const folderOf = (file: string): string | null => (file.startsWith(`${HOME}/`) && file.split("/").length > 3 ? file.split("/")[2] ?? null : null);
const featureOf = (file: string): string | null => (AROUND.has(folderOf(file) ?? "") ? null : folderOf(file));
const loadedFeature = (target: string): string | null => featureOf(target) || (/^apps\/api\/[^/.]+\/?$/.test(target) ? target.split("/")[2] ?? null : null);
const isTest = (file: string) => /\.test\.(cjs|cts|mts|ts)$/.test(file);
const isMisplaced = (file: string) => (isTest(file) && !/\/tests\/[^/]+$/.test(file)) || /(?<!\/tests)\/fixtures\//.test(file);
const isDoor = (target: string, feature: string) => target === `${HOME}/${feature}/index.cjs` || target === `${HOME}/${feature}/index.ts`;

const isServerCode = (file: string) => file.startsWith(`${HOME}/`) && !file.includes("/tests/");
const reachesPastStandIns = (file: string, target: string) => isServerCode(file) && PACKAGES.some((p) => `${target}/`.startsWith(p)) && !Object.hasOwn(REPLACED, target);
const isTestHelper = (file: string, target: string) => file.includes("/tests/") && target.startsWith("tests/shared/");

function brokenLoads(file: string, source: string): string[] {
  const from = featureOf(file);
  const broken: string[] = [];
  for (const [, loaded = ""] of source.matchAll(LOADS)) {
    const target = path.posix.join(path.posix.dirname(file), loaded);
    const to = loadedFeature(target);
    if (to && to !== from && !isDoor(target, to)) broken.push(`${file} loads ${target}: load the index file of ${HOME}/${to}`);
    if (from && !isTest(file) && to === null && !isTestHelper(file, target) && !PACKAGES.some((p) => target.startsWith(p))) broken.push(`${file} loads ${target}: a feature loads only its own files, other doors and packages`);
    if (reachesPastStandIns(file, target)) broken.push(`${file} loads ${target}: the server's tests have a stand-in only for ${Object.keys(REPLACED).join(" and ")}`);
    if (from && SHARED.has(from) && to && to !== from && !SHARED.has(to)) broken.push(`${file} loads ${target}: shared code knows no feature`);
  }
  for (const [call, argument = ""] of source.matchAll(CALLS)) {
    if (!PLAIN.test(argument) && (file.startsWith(`${HOME}/`) || /\bapi["'`\/]/.test(argument))) broken.push(`${file} has ${call.trim()}: name the file in one plain string`);
  }
  if (RENAMED.test(source)) broken.push(`${file} gives require another name: load with require itself`);
  return broken;
}

function sources(dir = ""): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.posix.join(dir, e.name);
    if (e.isDirectory()) return (SKIPPED.has(e.name) && !folderOf(`${at}/file`)) || e.name.startsWith(".") ? [] : sources(at);
    return SOURCE.test(e.name) && at !== `${HOME}/tests/doors.test.ts` ? [at] : [];
  });
}

test("a feature is used only through its door, from anywhere in the repo", () => {
  const broken = sources().flatMap((file) => brokenLoads(file, fs.readFileSync(path.join(ROOT, file), "utf8")));
  assert.deepEqual(broken, []);
});

test("reaching past a door is found, from another feature and from outside", () => {
  assert.equal(brokenLoads("apps/api/chat/routes.cjs", 'require("../operators/lending.cjs")').length, 1);
  assert.equal(brokenLoads("packages/model/scripts/a.cjs", 'require("../../../apps/api/operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("scripts/a.ts", 'import { x } from "../apps/api/operators/work.cjs"').length, 1);
  assert.equal(brokenLoads("apps/api/operators/work.cjs", 'require("../../../packages/model/scripts/replay.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/operators/work.cjs", 'require("../../checkup/server.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/operators/work.cjs", 'require("../loose.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/http/index.cjs", 'require("../operators/index.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/server.cjs", 'require("./operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/scripts/a.cjs", 'require("../operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/tests/a.test.cjs", 'require("../operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/operators/work.cjs", 'require("../server.cjs")').length, 1);
  assert.equal(brokenLoads("apps/api/operators/work.cjs", 'require("../scripts/a.cjs")').length, 1);
  assert.equal(brokenLoads("scripts/a.mjs", 'import "../apps/api/operators/work.cjs"').length, 1);
  assert.equal(brokenLoads("packages/model/scripts/a.cjs", "require(`../../../apps/api/operators/work.cjs`)").length, 1);
  assert.equal(brokenLoads("packages/model/scripts/a.cjs", 'require.resolve("../../../apps/api/operators/work.cjs")').length, 1);
});

test("the helpers every suite shares are for a feature's tests folder, not for its code", () => {
  const load = (depth: string) => `import { found } from "${depth}tests/shared/found.ts";`;
  assert.deepEqual(brokenLoads("apps/api/story/tests/fixtures/sheets.ts", load("../../../../../")), []);
  assert.equal(brokenLoads("apps/api/story/sheets.ts", load("../../../")).length, 1);
  assert.equal(brokenLoads("apps/api/story/tests/fixtures/sheets.ts", 'import { x } from "../../../../../tests/unit/plugin_store.ts";').length, 1);
});

test("the server's code loads the clients only through the files its tests have stand-ins for", () => {
  for (const file of Object.keys(REPLACED)) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), file);
    assert.deepEqual(brokenLoads("apps/api/server.ts", `import { x } from "../../${file}";`), []);
  }
  for (const file of ["packages/model-client/chain.ts", "packages/model-client/session.ts", "packages/lane-client/index.ts", "packages/lane-client/client.ts", "packages/lane-client"]) {
    for (const load of [`import { x } from "../../../${file}";`, `import type { X } from "../../../${file}";`, `export * from "../../../${file}";`, `await import("../../../${file}")`]) assert.notEqual(brokenLoads("apps/api/chain/running.ts", load).length, 0, load);
    assert.equal(brokenLoads("apps/api/server.ts", `import { x } from "../../${file}";`).length, 1, file);
    assert.deepEqual(brokenLoads("apps/api/chain/tests/a.test.ts", `import { x } from "../../../../${file}";`), [], file);
  }
});

test("a load written another way is found too", () => {
  const ways = [
    'require (  "../../../apps/api/operators/work.cjs")',
    'require(/* the queue */ "../../../apps/api/operators/work.cjs")',
    'import { x } from"../../../apps/api/operators/work.cjs"',
    'require("../../../apps/api/operators")',
    'require(path.join(ROOT, "apps/api/operators/work.cjs"))',
    'require("../../../apps/" + "api/operators/work.cjs")',
    "require(`${ROOT}/apps/api/operators/work.cjs`)",
    'createRequire(ROOT)("./apps/api/operators/work.cjs")',
    "const load = require;",
  ];
  for (const way of ways) assert.equal(brokenLoads("packages/model/scripts/a.cjs", way).length, 1, way);
  assert.equal(brokenLoads("apps/api/chat/routes.cjs", "require(name)").length, 1);
  assert.equal(brokenLoads("apps/api/server.cjs", 'require(path.join(__dirname, "operators/work.cjs"))').length, 1);
  assert.deepEqual(brokenLoads("apps/checkup/server.cjs", 'require(path.join(__dirname, "detect.js"))'), []);
});

test("TypeScript files keep to the doors too", () => {
  assert.equal(brokenLoads("apps/api/chat/routes.ts", 'import { lend } from "../operators/lending.ts";').length, 1);
  assert.equal(brokenLoads("apps/api/chat/routes.ts", 'import type { Loan } from "../operators/lending.ts";').length, 1);
  assert.equal(brokenLoads("apps/api/http/index.ts", 'export { x } from "../operators/index.ts";').length, 1);
  assert.deepEqual(brokenLoads("apps/api/chat/routes.ts", 'import { sendJson } from "../http/index.ts"; import { Chats } from "./chats.ts";'), []);
  assert.deepEqual(brokenLoads("apps/api/chat/routes.test.ts", 'import { x } from "../../../tests/shared/fails-until-fixed.ts";'), []);
  for (const ending of ["mts", "cts"]) {
    assert.match(`routes.${ending}`, SOURCE);
    assert.deepEqual(brokenLoads(`apps/api/chat/routes.test.${ending}`, 'import { x } from "../../../tests/shared/fails-until-fixed.ts";'), [], ending);
  }
});

test("a door, a feature's own files and a package may be loaded", () => {
  assert.deepEqual(brokenLoads("apps/api/server.cjs", 'require("./operators/index.cjs"); require("../../packages/model-client/index.ts")'), []);
  assert.deepEqual(brokenLoads("apps/api/operators/routes.cjs", 'require("./work.cjs"); require("../http/index.cjs"); require("../../../packages/lane-client/lane.ts"); require("fs")'), []);
});

test("the API server's folder holds only folders, a README, its settings for TypeScript and the server that starts them", () => {
  const loose = fs.readdirSync(path.join(ROOT, HOME), { withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => e.name);
  assert.deepEqual(loose.sort(), ["README.md", "package.json", "server.ts", "tsconfig.json"]);
});

test("every test is in the tests folder of the code it tests, with its fixtures", () => {
  const files = fs.readdirSync(path.join(ROOT, HOME), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(ROOT, path.join(e.parentPath, e.name)));
  assert.ok(files.includes(`${HOME}/picks/tests/picks.test.ts`));
  assert.deepEqual(files.filter(isMisplaced), []);
});

test("a test or a fixture beside the code is found, and one in a tests folder isn't", () => {
  for (const file of ["picks/a.test.cjs", "story/pages/a.test.ts", "picks/tests/deeper/a.test.ts", "story/fixtures/told.json", "a.test.ts"]) assert.ok(isMisplaced(`${HOME}/${file}`), file);
  for (const file of ["picks/tests/a.test.cjs", "story/pages/tests/a.test.ts", "story/tests/fixtures/before/told.json", "tests/a.test.ts", "wallet-gate/latest-price.ts"]) assert.ok(!isMisplaced(`${HOME}/${file}`), file);
});

function loadsOf(file: string): string[] {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  return [...source.matchAll(LOADS)].map(([, loaded = ""]) => path.posix.join(path.posix.dirname(file), loaded));
}

function onlyForTests(files: string[], loads: (file: string) => string[]): string[] {
  const used = new Set(files.filter((file) => !file.includes("/tests/")).flatMap(loads));
  const tested = new Set(files.filter((file) => file.includes("/tests/")).flatMap(loads));
  return files.filter((file) => featureOf(file) && !file.includes("/tests/") && tested.has(file) && !used.has(file));
}

test("a helper that only tests load is in a tests folder too", () => {
  assert.deepEqual(onlyForTests(sources(HOME), loadsOf), []);
});

test("a helper beside the code is found, and code that a test loads isn't taken for one", () => {
  const loads: Record<string, string[]> = { "apps/api/chat/index.ts": ["apps/api/chat/chats.ts"], "apps/api/chat/chats.ts": [], "apps/api/chat/fake.ts": [], "apps/api/chat/tests/a.test.ts": ["apps/api/chat/fake.ts", "apps/api/chat/chats.ts"] };
  assert.deepEqual(onlyForTests(Object.keys(loads), (file) => loads[file] ?? []), ["apps/api/chat/fake.ts"]);
});

const isJavaScript = (file: string) => /\.(cjs|mjs|js|jsx)$/.test(file);
const filesIn = (folder: string) => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", folder], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((file) => file && fs.existsSync(path.join(ROOT, file)));

test("every file of the API server is TypeScript, its tests too", () => {
  const files = filesIn(HOME);
  assert.ok(files.includes(`${HOME}/server.ts`));
  assert.deepEqual(files.filter(isJavaScript), []);
});

test("the lane client and the model client are TypeScript, except the example the docs page shows", () => {
  for (const [folder, allowed] of [["packages/lane-client", ["packages/lane-client/examples/first-question.cjs"]], ["packages/model-client", []]] as const) {
    const files = filesIn(folder);
    assert.ok(files.includes(`${folder}/index.ts`));
    assert.deepEqual(files.filter(isJavaScript), allowed);
  }
});

test("a JavaScript file is told from a TypeScript one", () => {
  assert.deepEqual(["a.cjs", "a.test.cjs", "a.mjs", "a.js", "a.jsx", "a.ts", "a.cts", "a.json"].filter(isJavaScript), ["a.cjs", "a.test.cjs", "a.mjs", "a.js", "a.jsx"]);
});

test("every folder in the API server has a README, and every feature a door", () => {
  const folders = fs.readdirSync(path.join(ROOT, HOME), { withFileTypes: true }).filter((e) => e.isDirectory());
  const missing = folders.flatMap((f) => (AROUND.has(f.name) ? [["README.md"]] : [["index.cjs", "index.ts"], ["README.md"]]).filter((names) => names.filter((n) => fs.existsSync(path.join(ROOT, HOME, f.name, n))).length !== 1).map((names) => `${HOME}/${f.name}/${names.join(" or ")}`));
  assert.deepEqual(missing, []);
});
