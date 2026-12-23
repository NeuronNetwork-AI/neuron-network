#!/usr/bin/env node
// Keeps the tests table in README.md in step with the code.
//
//   node scripts/test-table.cjs            rewrite the table (npm run readme:tests)
//   node scripts/test-table.cjs --check    exit 1 if the table is out of date (npm run readme:check)
//
// It counts the tests each suite holds by reading the source. It doesn't run them: the
// "Run it with" column says how, and the workflows in .github/workflows run the ones marked there.
"use strict";

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const readme = path.join(root, "README.md");
const START = "<!-- tests:start (written by scripts/test-table.cjs, don't edit by hand) -->";
const END = "<!-- tests:end -->";

const SKIP = new Set(["node_modules", "target", "target-avx2", ".git", "dist"]);

/** Every file under `dir` (relative to the repo) whose name ends with `ext`. */
function files(dir, ext) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(ext)) out.push(p);
    }
  };
  walk(path.join(root, dir));
  return out.sort();
}

function count(list, re) {
  let n = 0;
  for (const f of list) n += (fs.readFileSync(f, "utf8").match(re) || []).length;
  return n;
}

const MOCHA = /^\s*it\(/gm;
const NODE_TEST = /^\s*test\(/gm;
const WEB_TEST = /^\s*test(\.(for|each|fails))?[(<]/gm;
const RUST = /^\s*#\[(tokio::)?test\b/gm;
const RUST_IGNORED = /^\s*#\[ignore\b/gm;

const isUnit = (file) => path.dirname(file) === path.join(root, "tests", "unit");

function rust(dir) {
  const list = files(dir, ".rs");
  return { tests: count(list, RUST), ignored: count(list, RUST_IGNORED) };
}

/** The terminal's tests are the files `npm run terminal:test` names. */
function terminalTests() {
  const script = require(path.join(root, "package.json")).scripts["terminal:test"];
  const patterns = [...script.matchAll(/'([^']+\.test\.cjs)'/g)].map((m) => m[1]);
  const list = patterns.flatMap((p) => fs.globSync(p, { cwd: root })).map((f) => path.join(root, f));
  return { tests: count(list, NODE_TEST), ignored: 0 };
}

const suites = [
  {
    name: "Solana programs and the agent plugin, on a local validator",
    where: "`tests/`",
    ...{ tests: count(files("tests", ".ts").filter((f) => !isUnit(f)), MOCHA), ignored: 0 },
    run: "`anchor test`",
    push: false,
  },
  {
    name: "The SDK and the agent plugin, without a validator",
    where: "`tests/unit/`",
    ...{ tests: count(files("tests/unit", ".ts"), MOCHA), ignored: 0 },
    run: "`npm run sdk:test`",
    push: true,
  },
  {
    name: "The site's pages, in a small fake browser",
    where: "`tests/site/`",
    ...{ tests: count(files("tests/site", ".test.cjs"), NODE_TEST), ignored: 0 },
    run: "`npm run site:test`",
    push: true,
  },
  {
    name: "The site's pages in React",
    where: "`apps/web/`",
    ...{ tests: count([...files("apps/web", ".test.ts"), ...files("apps/web", ".test.tsx")], WEB_TEST), ignored: 0 },
    run: "`npm run web:test`",
    push: true,
  },
  { name: "Solana programs, unit tests", where: "`programs/`", ...rust("programs"), run: "`cargo test`", push: true },
  {
    name: "The rollup's sequencer",
    where: "`apps/chain/sequencer/`",
    ...rust("apps/chain/sequencer"),
    run: "`npm run chain:test`",
    push: true,
  },
  { name: "The rollup's node", where: "`apps/chain/node/`", ...rust("apps/chain/node"), run: "`npm run chain:test`", push: true },
  { name: "The model's math", where: "`packages/model/core/`", ...rust("packages/model/core"), run: "`npm run model:test`", push: true },
  { name: "The model lane's engine", where: "`packages/model/engine/`", ...rust("packages/model/engine"), run: "`npm run model:test`", push: true },
  { name: "The terminal's driver", where: "`apps/terminal/`, `packages/`", ...terminalTests(), run: "`npm run terminal:test`", push: true },
  {
    name: "The story replay",
    where: "`packages/model/scripts/replay.test.cjs`",
    ...{ tests: count([path.join(root, "packages/model/scripts/replay.test.cjs")], NODE_TEST), ignored: 0 },
    run: "`npm run model:replay:test`",
    push: true,
  },
  {
    name: "The wallet check-up",
    where: "`apps/checkup/`",
    ...{ tests: count(files("apps/checkup", ".test.cjs"), NODE_TEST), ignored: count(files("apps/checkup", ".test.cjs"), /^\s*test\([^\n]*skip:/gm) },
    run: "`npm run checkup:test`",
    push: true,
  },
];

function table() {
  const rows = suites.map((s) => {
    const n = s.ignored ? `${s.tests} (${s.ignored} only run when asked for)` : String(s.tests);
    return `| ${s.name} | ${s.where} | ${n} | ${s.run} | ${s.push ? "Yes" : "No"} |`;
  });
  const total = suites.reduce((a, s) => a + s.tests, 0);
  return [
    START,
    "| Suite | Where | Tests | Run it with | On GitHub |",
    "|---|---|---|---|---|",
    ...rows,
    `| **All** | | **${total}** | | |`,
    END,
  ].join("\n");
}

const text = fs.readFileSync(readme, "utf8");
const a = text.indexOf(START);
const b = text.indexOf(END);
if (a < 0 || b < a) {
  console.error(`README.md has no tests table markers:\n  ${START}\n  ${END}`);
  process.exit(1);
}
const next = text.slice(0, a) + table() + text.slice(b + END.length);

if (process.argv.includes("--check")) {
  if (next !== text) {
    console.error("README.md: the tests table doesn't match the code. Run `npm run readme:tests` and commit the result.");
    process.exit(1);
  }
  console.log("README.md: the tests table matches the code.");
} else if (next !== text) {
  fs.writeFileSync(readme, next);
  console.log("README.md: tests table rewritten.");
} else {
  console.log("README.md: tests table already up to date.");
}
