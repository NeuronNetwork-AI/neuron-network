"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const HOME = "apps/terminal";
const SOURCE = /\.(cjs|mjs|js|ts|tsx)$/;
const SHARED = new Set(["http", "signatures", "words", "record"]);
const PACKAGES = ["lane-client/"];
const SKIPPED = new Set(["node_modules", "target", ".git", "dist", "weights"]);
const LOADS = /(?:(?:require|require\.resolve|import)\(\s*|\bfrom\s+|\bimport\s+)["'`](\.\.?\/[^"'`]+)["'`]/g;

const featureOf = (file) => (file.startsWith(`${HOME}/`) && file.split("/").length > 3 ? file.split("/")[2] : null);
const isTest = (file) => /\.test\.cjs$/.test(file);

function brokenLoads(file, source) {
  const from = featureOf(file);
  const broken = [];
  for (const m of source.matchAll(LOADS)) {
    const target = path.posix.join(path.posix.dirname(file), m[1]);
    const to = featureOf(target);
    if (to && to !== from && target !== `${HOME}/${to}/index.cjs`) broken.push(`${file} loads ${target}: load ${HOME}/${to}/index.cjs`);
    if (from && !isTest(file) && to === null && !PACKAGES.some((p) => target.startsWith(p))) broken.push(`${file} loads ${target}: a feature loads only its own files, other doors and packages`);
    if (SHARED.has(from) && to && to !== from && !SHARED.has(to)) broken.push(`${file} loads ${target}: shared code knows no feature`);
  }
  return broken;
}

function sources(dir = "") {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.posix.join(dir, e.name);
    if (e.isDirectory()) return SKIPPED.has(e.name) || e.name.startsWith(".") ? [] : sources(at);
    return SOURCE.test(e.name) ? [at] : [];
  });
}

test("a feature is used only through its door, from anywhere in the repo", () => {
  const broken = sources().flatMap((file) => brokenLoads(file, fs.readFileSync(path.join(ROOT, file), "utf8")));
  assert.deepEqual(broken, []);
});

test("reaching past a door is found, from another feature and from outside", () => {
  assert.equal(brokenLoads("apps/terminal/chat/routes.cjs", 'require("../operators/lending.cjs")').length, 1);
  assert.equal(brokenLoads("llm/terminal.cjs", 'require("../apps/terminal/operators/work.cjs")').length, 1);
  assert.equal(brokenLoads("scripts/a.ts", 'import { x } from "../apps/terminal/operators/work.cjs"').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../../../llm/asks.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../../../checkup/server.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/operators/work.cjs", 'require("../loose.cjs")').length, 1);
  assert.equal(brokenLoads("apps/terminal/http/index.cjs", 'require("../operators/index.cjs")').length, 1);
  assert.equal(brokenLoads("scripts/a.mjs", 'import "../apps/terminal/operators/work.cjs"').length, 1);
  assert.equal(brokenLoads("llm/terminal.cjs", "require(`../apps/terminal/operators/work.cjs`)").length, 1);
  assert.equal(brokenLoads("llm/terminal.cjs", 'require.resolve("../apps/terminal/operators/work.cjs")').length, 1);
});

test("a door, a feature's own files and a package may be loaded", () => {
  assert.deepEqual(brokenLoads("llm/terminal.cjs", 'require("../apps/terminal/operators/index.cjs"); require("./chain.cjs")'), []);
  assert.deepEqual(brokenLoads("apps/terminal/operators/routes.cjs", 'require("./work.cjs"); require("../http/index.cjs"); require("../../../lane-client/lane.cjs"); require("fs")'), []);
});

test("the terminal's folder holds only folders, a README and this check", () => {
  const loose = fs.readdirSync(path.join(ROOT, HOME), { withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => e.name);
  assert.deepEqual(loose.sort(), ["README.md", "doors.test.cjs"]);
});

test("every folder in the terminal has a door and a README", () => {
  const folders = fs.readdirSync(path.join(ROOT, HOME), { withFileTypes: true }).filter((e) => e.isDirectory());
  const missing = folders.flatMap((f) => ["index.cjs", "README.md"].map((n) => `${HOME}/${f.name}/${n}`)).filter((f) => !fs.existsSync(path.join(ROOT, f)));
  assert.deepEqual(missing, []);
});
