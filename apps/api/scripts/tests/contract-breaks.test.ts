import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const SCRIPT = path.join(import.meta.dirname, "../contract-breaks.sh");
const CONTRACT = "apps/api/contract/openapi.json";
const PLANNED = "apps/api/contract/planned-breaks.txt";
const STAND_IN_DOCKER = `#!/bin/sh
while [ "$1" != "-v" ]; do shift; done
work="\${2%%:*}"
for name in before.json after.json planned.txt; do echo "$name: $(cat "$work/$name")"; done
echo "asked: $*" | sed "s#$work#WORK#"
exit "$STAND_IN_ANSWER"
`;

function repoWith(t: TestContext, committed: Record<string, string>) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "contract-breaks-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text, { mode: 0o755 });
  };
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir });
  git("init", "-q");
  for (const [file, text] of Object.entries(committed)) write(file, text);
  git("add", "-A");
  git("commit", "-q", "-m", "before");
  write("bin/docker", STAND_IN_DOCKER);
  write(CONTRACT, "the contract now");
  write(PLANNED, "a planned break");
  const compare = (toolAnswers: number) => {
    const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, STAND_IN_ANSWER: String(toolAnswers) };
    const { status, stdout, stderr } = spawnSync("sh", [SCRIPT, "HEAD"], { cwd: dir, env, encoding: "utf8" });
    return { status, stdout, stderr };
  };
  return { compare };
}

test("the contract is compared with the one before, with the planned breaks let through", (t) => {
  const { compare } = repoWith(t, { [CONTRACT]: "the contract before" });

  const { status, stdout } = compare(0);

  assert.equal(status, 0);
  assert.match(stdout, /^before\.json: the contract before\nafter\.json: the contract now\nplanned\.txt: a planned break\n/);
  assert.match(stdout, /breaking \/work\/before\.json \/work\/after\.json --err-ignore \/work\/planned\.txt --warn-ignore \/work\/planned\.txt --fail-on WARN\n$/);
});

test("a break the tool finds fails the check", (t) => {
  const { compare } = repoWith(t, { [CONTRACT]: "the contract before" });

  assert.equal(compare(1).status, 1);
});

test("a branch from before there was a contract has nothing to break", (t) => {
  const { compare } = repoWith(t, { "README.md": "no contract" });

  const { status, stdout } = compare(1);

  assert.deepEqual([status, stdout], [0, "HEAD has no contract yet, so there is nothing to break\n"]);
});

test("a contract that was moved fails the check, so no break is missed", (t) => {
  const { compare } = repoWith(t, { "apps/server/contract/openapi.json": "the contract before" });

  const { status, stderr } = compare(0);

  assert.deepEqual([status, stderr], [1, "HEAD keeps its openapi.json somewhere else than apps/api/contract/openapi.json\n"]);
});
