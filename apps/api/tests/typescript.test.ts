import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const ROOT = path.join(import.meta.dirname, "../../..");
const CONFIG = path.join(ROOT, "apps/api/tsconfig.json");
const TSC = path.join(ROOT, "node_modules/typescript/bin/tsc");
const MISTAKES: Record<string, [text: string, code: string]> = {
  "wrong-type.ts": ['export const calls: number = "five";', "TS2322"],
  "no-type.ts": ["export const cost = (calls) => calls;", "TS7006"],
  "maybe-missing.ts": ["export const first = (list: string[]): string => list[0];", "TS2322"],
  "needs-a-build.ts": ["export enum State { Open }", "TS1294"],
};

function errorsIn(t: TestContext, files: Record<string, string>): string[] {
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

const patternsOf = (script: string) => [...script.matchAll(/'([^']+)'/g)].map(([, pattern = ""]) => pattern);

test("typecheck, the command GitHub runs, reads the server's own config and the clients'", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const checks = fs.readFileSync(path.join(ROOT, ".github/workflows/checks.yml"), "utf8");

  assert.match(scripts.typecheck, /tsc --noEmit -p apps\/api\b/);
  assert.match(scripts.typecheck, /tsc --noEmit -p tsconfig\.mts\.json\b/);
  for (const folder of ["packages/lane-client", "packages/model-client", "packages/model"]) {
    assert.ok(scripts.typecheck.split(" && ").includes(`tsc --noEmit -p ${folder}`), folder);
    assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, folder, "tsconfig.json"), "utf8")).extends, "../../tsconfig.strict.json");
  }
  assert.match(checks, /^\s+(?:run: )?npm run typecheck$/m);
});

test("api:test runs the server's TypeScript tests too", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const runs = (script: string, file: string) => patternsOf(script).some((pattern) => path.matchesGlob(file, pattern));

  for (const name of ["api:test", "api:test:all"]) {
    assert.ok(runs(scripts[name], "apps/api/signatures/tests/signatures.test.ts"), name);
    assert.ok(runs(scripts[name], "apps/api/tests/doors.test.ts"), name);
  }
});

const WITH_ITS_OWN_RUNNER = "apps/web/";
const RUN_BY_THEMSELVES = ["packages/model-client/tests/pq.chain.test.ts", "packages/model-client/tests/pq.test.ts"];

test("every TypeScript test in the repo is run by its suite's command and read by typecheck", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const tests = execFileSync("git", ["ls-files", "*.test.ts"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((file) => file && !file.startsWith(WITH_ITS_OWN_RUNNER));
  const run = ["api:test", "site:test", "checkup:test", "extension:test", "model:replay:test"].flatMap((name) => patternsOf(scripts[name]));
  const checked = [...scripts.typecheck.matchAll(/-p (\S+)/g)].map(([, folder]) => `${folder}/`);

  for (const folder of ["apps/api/", "apps/checkup/", "apps/extension/", "packages/lane-client/", "packages/model-client/", "packages/model/", "tests/site/"]) assert.ok(tests.some((file) => file.startsWith(folder)), folder);
  assert.deepEqual(tests.filter((file) => !run.some((pattern) => path.matchesGlob(file, pattern))), RUN_BY_THEMSELVES);
  assert.deepEqual(tests.filter((file) => !checked.some((folder) => file.startsWith(folder))), []);
});

test("GitHub runs the tests and the type check of the site's React pages, which have a runner of their own", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const web = JSON.parse(fs.readFileSync(path.join(ROOT, WITH_ITS_OWN_RUNNER, "package.json"), "utf8"));
  const checks = fs.readFileSync(path.join(ROOT, ".github/workflows/checks.yml"), "utf8");

  assert.deepEqual([scripts["web:test"], web.scripts.test], ["npm --prefix apps/web test", "vp test"]);
  assert.deepEqual([scripts["web:check"], web.scripts.check], ["npm --prefix apps/web run check", "vp check --deny-warnings && node rules/checkPagesAndStyles.ts"]);
  assert.match(checks, /^\s+run: npm run web:test$/m);
  assert.match(checks, /^\s+run: npm run web:check$/m);
});

test("the tests that run by themselves are in the guide, and GitHub runs the one that needs nothing built", () => {
  const linesOf = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

  for (const file of RUN_BY_THEMSELVES) assert.ok(linesOf("CONTRIBUTING.md").includes(`node ${file}`), file);
  assert.match(linesOf(".github/workflows/checks.yml"), /^\s+run: node packages\/model-client\/tests\/pq\.test\.ts$/m);
});
