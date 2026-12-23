"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "../../..");
const CONFIG = path.join(ROOT, "apps/api/tsconfig.json");
const TSC = path.join(ROOT, "node_modules/typescript/bin/tsc");
const MISTAKES = {
  "wrong-type.ts": ['export const calls: number = "five";', "TS2322"],
  "no-type.ts": ["export const cost = (calls) => calls;", "TS7006"],
  "maybe-missing.ts": ["export const first = (list: string[]): string => list[0];", "TS2322"],
  "needs-a-build.ts": ["export enum State { Open }", "TS1294"],
};

function errorsIn(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-types-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  fs.writeFileSync(path.join(dir, "package.json"), '{ "type": "module" }');
  fs.writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ extends: CONFIG, compilerOptions: { types: [] }, include: ["*.ts"], exclude: [] }));
  const { stdout } = spawnSync(process.execPath, [TSC, "-p", dir, "--pretty", "false"], { encoding: "utf8" });
  return stdout.split("\n").flatMap((line) => line.match(/([\w-]+\.ts)\(.*error (TS\d+)/)?.slice(1, 3).join(" ") ?? []);
}

test("strict checks catch a wrong type, a missing type, a missing item and code Node can't run", (t) => {
  const files = Object.fromEntries(Object.entries(MISTAKES).map(([name, [text]]) => [name, text]));
  const expected = Object.entries(MISTAKES).map(([name, [, code]]) => `${name} ${code}`);

  assert.deepEqual(errorsIn(t, files).sort(), expected.sort());
});

test("typecheck, the command GitHub runs, reads the server's own config", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const checks = fs.readFileSync(path.join(ROOT, ".github/workflows/checks.yml"), "utf8");

  assert.match(scripts.typecheck, /tsc --noEmit -p apps\/api\b/);
  assert.match(checks, /^\s+(?:run: )?npm run typecheck$/m);
});

test("api:test runs the server's TypeScript tests too", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const patternsOf = (script) => [...script.matchAll(/'([^']+)'/g)].map(([, pattern]) => pattern);
  const runs = (script, file) => patternsOf(script).some((pattern) => path.matchesGlob(file, pattern));

  for (const name of ["api:test", "api:test:all"]) {
    assert.ok(runs(scripts[name], "apps/api/signatures/tests/signatures.test.ts"), name);
    assert.ok(runs(scripts[name], "apps/api/tests/doors.test.cjs"), name);
  }
});
