// node --test apps/api/tests/dockerfile.test.cjs
//
// The server's image holds every file the terminal loads: a file left out of
// deploy/terminal/Dockerfile only shows when the deployed server fails to start.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../../..");

/** The repo's own files `file` loads, and theirs, as paths from the repo root. */
function loaded(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const m of fs.readFileSync(path.join(root, file), "utf8").matchAll(/(?:require\(|\bfrom |\bimport )"(\.\.?\/[^"]+)"/g)) {
    let next = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1]));
    if (!/\.(cjs|js|json|ts)$/.test(next)) next += fs.existsSync(path.join(root, `${next}.cjs`)) ? ".cjs" : ".js";
    loaded(next, seen);
  }
  return seen;
}

const lines = fs.readFileSync(path.join(root, "deploy/terminal/Dockerfile"), "utf8").replaceAll("\\\n", "").split("\n");
const copied = lines.filter((line) => line.startsWith("COPY ")).flatMap((line) => line.split(/\s+/).slice(1));
const isCopied = (f) => copied.some((c) => path.matchesGlob(f, c) || f.startsWith(`${c}/`));

test("the server's image holds every file the terminal loads", () => {
  assert.deepStrictEqual([...loaded("apps/api/server.cjs")].filter((f) => !isCopied(f)), []);
});

test("every script the image links at its old path is one it holds", () => {
  const linked = lines.filter((line) => line.includes("ln -s")).flatMap((line) => [...line.matchAll(/ \.\.\/(\S+\.cjs)/g)].map(([, file]) => file));
  assert.ok(linked.includes("apps/api/server.cjs"));
  assert.deepStrictEqual(linked.filter((f) => !fs.existsSync(path.join(root, f)) || !isCopied(f)), []);
});
