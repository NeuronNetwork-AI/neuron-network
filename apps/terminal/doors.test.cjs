"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const HOME = "apps/terminal";
const SOURCE = /\.(cjs|mjs|js|ts|tsx)$/;
const AROUND = new Set(["tests", "scripts", "deploy"]);
const SHARED = new Set(["http", "signatures", "words", "record"]);
const PACKAGES = ["packages/lane-client/"];
const SKIPPED = new Set(["node_modules", "target", ".git", "dist", "weights"]);
const GAP = String.raw`(?:\s|\/\*[^*]*\*\/)*`;
const LOADS = new RegExp(String.raw`(?:\b(?:require|require\.resolve|import)${GAP}\(${GAP}|\bfrom${GAP}|\bimport${GAP})["'\x60](\.\.?\/[^"'\x60]+)["'\x60]`, "g");
const CALLS = new RegExp(String.raw`\b(?:require|require\.resolve|import)${GAP}\(${GAP}([^\n]*)`, "g");
const PLAIN = /^(["'`])[^"'`$]*\1\s*\)/;
const RENAMED = /\bcreateRequire\b|=\s*require\s*(?:[;,\n]|$)/;

const folderOf = (file) => (file.startsWith(`${HOME}/`) && file.split("/").length > 3 ? file.split("/")[2] : null);
const featureOf = (file) => (AROUND.has(folderOf(file)) ? null : folderOf(file));
const loadedFeature = (target) => featureOf(target) || (/^apps\/terminal\/[^/.]+\/?$/.test(target) ? target.split("/")[2] : null);
const isTest = (file) => /\.test\.cjs$/.test(file);

function brokenLoads(file, source) {
  const from = featureOf(file);
  const broken = [];
  for (const m of source.matchAll(LOADS)) {
    const target = path.posix.join(path.posix.dirname(file), m[1]);
    const to = loadedFeature(target);
    if (to && to !== from && target !== `${HOME}/${to}/index.cjs`) broken.push(`${file} loads ${target}: load ${HOME}/${to}/index.cjs`);
    if (from && !isTest(file) && to === null && !PACKAGES.some((p) => target.startsWith(p))) broken.push(`${file} loads ${target}: a feature loads only its own files, other doors and packages`);
    if (SHARED.has(from) && to && to !== from && !SHARED.has(to)) broken.push(`${file} loads ${target}: shared code knows no feature`);
  }
  for (const [call, argument] of source.matchAll(CALLS)) {
    if (!PLAIN.test(argument) && (file.startsWith(`${HOME}/`) || /terminal["'`\/]/.test(argument))) broken.push(`${file} has ${call.trim()}: name the file in one plain string`);
  }
  if (RENAMED.test(source)) broken.push(`${file} gives require another name: load with require itself`);
  return broken;
}

function sources(dir = "") {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.posix.join(dir, e.name);
    if (e.isDirectory()) return (SKIPPED.has(e.name) && !folderOf(`${at}/file`)) || e.name.startsWith(".") ? [] : sources(at);
    return SOURCE.test(e.name) && at !== `${HOME}/doors.test.cjs` ? [at] : [];
  });
}

test("a feature is used only through its door, from anywhere in the repo", () => {
  const broken = sources().flatMap((file) => brokenLoads(file, fs.readFileSync(path.join(ROOT, file), "utf8")));
  assert.deepEqual(broken, []);
});

test("reaching past a door is found, from another feature and from outside", () => {
  assert.equal(brokenLoads("apps/terminal/chat/routes.cjs", 'require("../operators/lending.cjs")').length, 1);
  assert.equal(brokenLoads("packages/model/scripts/a.cjs", 'require("../../../apps/terminal/operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("scripts/a.ts", 'import { x } from "../apps/terminal/operators/work.cjs"').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../../../packages/model-client/index.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../../checkup/server.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../loose.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/http/index.cjs", 'require("../operators/index.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/server.cjs", 'require("./operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/scripts/a.cjs", 'require("../operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/tests/a.test.cjs", 'require("../operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../server.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../scripts/a.cjs")').length, 1);
  assert.equal(brokenLoads("scripts/a.mjs", 'import "../apps/terminal/operators/work.cjs"').length, 1);
  assert.equal(brokenLoads("packages/model/scripts/a.cjs", "require(`../../../apps/terminal/operators/work.cjs`)").length, 1);
  assert.equal(brokenLoads("packages/model/scripts/a.cjs", 'require.resolve("../../../apps/terminal/operators/work.cjs")').length, 1);
});

test("a load written another way is found too", () => {
  const ways = [
    'require (  "../../../apps/terminal/operators/work.cjs")',
    'require(/* the queue */ "../../../apps/terminal/operators/work.cjs")',
    'import { x } from"../../../apps/terminal/operators/work.cjs"',
    'require("../../../apps/terminal/operators")',
    'require(path.join(ROOT, "apps/terminal/operators/work.cjs"))',
    'require("../../../apps/" + "terminal/operators/work.cjs")',
    "require(`${ROOT}/apps/terminal/operators/work.cjs`)",
    'createRequire(ROOT)("./apps/terminal/operators/work.cjs")',
    "const load = require;",
  ];
  for (const way of ways) assert.equal(brokenLoads("packages/model/scripts/a.cjs", way).length, 1, way);
  assert.equal(brokenLoads("apps/terminal/chat/routes.cjs", "require(name)").length, 1);
  assert.equal(brokenLoads("apps/terminal/server.cjs", 'require(path.join(__dirname, "operators/work.cjs"))').length, 1);
  assert.deepEqual(brokenLoads("apps/checkup/server.cjs", 'require(path.join(__dirname, "detect.js"))'), []);
});

test("a door, a feature's own files and a package may be loaded", () => {
  assert.deepEqual(brokenLoads("apps/terminal/server.cjs", 'require("./operators/index.cjs"); require("../../packages/model-client/index.cjs")'), []);
  assert.deepEqual(brokenLoads("apps/terminal/operators/routes.cjs", 'require("./work.cjs"); require("../http/index.cjs"); require("../../../packages/lane-client/lane.cjs"); require("fs")'), []);
});

test("the terminal's folder holds only folders, a README, this check and the server that starts them", () => {
  const loose = fs.readdirSync(path.join(ROOT, HOME), { withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => e.name);
  assert.deepEqual(loose.sort(), ["README.md", "doors.test.cjs", "server.cjs"]);
});

test("every folder in the terminal has a README, and every feature a door", () => {
  const folders = fs.readdirSync(path.join(ROOT, HOME), { withFileTypes: true }).filter((e) => e.isDirectory());
  const missing = folders.flatMap((f) => (AROUND.has(f.name) ? ["README.md"] : ["index.cjs", "README.md"]).map((n) => `${HOME}/${f.name}/${n}`)).filter((f) => !fs.existsSync(path.join(ROOT, f)));
  assert.deepEqual(missing, []);
});
