import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

import { oldPathImage } from "./old-path-image.ts";

const ROOT = path.join(import.meta.dirname, "../../..");
const DOCKERFILE = "deploy/terminal/Dockerfile";
const SELF = "apps/api/tests/old-paths.test.ts";
const MAY_NAME_THE_OLD_FOLDER = [DOCKERFILE, "apps/api/deploy/README.md", SELF];
const OLD_NAMES = /apps\/terminal\b|npm run terminal\b|\bterminal:test\b/;
const HELD = ["apps/api", "packages/model/scripts"];

const dockerfile = () => fs.readFileSync(path.join(ROOT, DOCKERFILE), "utf8").replaceAll("\\\n", "").split("\n");

function imageWithItsLinks(t: TestContext): string {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-image-"));
  t.after(() => fs.rmSync(app, { recursive: true, force: true }));
  for (const dir of HELD) fs.cpSync(path.join(ROOT, dir), path.join(app, dir), { recursive: true });
  const links = dockerfile().filter((line) => line.startsWith("RUN mkdir deploy llm"));
  assert.equal(links.length, 1);
  execFileSync("sh", ["-c", (links[0] ?? "").slice("RUN ".length)], { cwd: app });
  return fs.realpathSync(app);
}

test("a setting or start command that names an old folder still finds the server's files", (t) => {
  const app = imageWithItsLinks(t);
  const found = (file: string) => (fs.existsSync(path.join(app, file)) ? path.relative(app, fs.realpathSync(path.join(app, file))) : "nothing");

  assert.equal(found("apps/terminal/server.cjs"), "apps/api/server.ts");
  assert.equal(found("apps/api/server.cjs"), "apps/api/server.ts");
  assert.equal(found("apps/terminal/deploy/start.sh"), "apps/api/deploy/start.sh");
  assert.equal(found("apps/terminal/deploy/chat-models.json"), "apps/api/deploy/chat-models.json");
  assert.equal(found("deploy/terminal/start.sh"), "apps/api/deploy/start.sh");
  assert.equal(found("llm/terminal.cjs"), "apps/api/server.ts");
  for (const script of ["asks-backup", "picks-backup", "profiles-backup", "story-backup", "pages-check"]) {
    for (const folder of ["llm", "apps/api/scripts", "apps/terminal/scripts"]) assert.equal(found(`${folder}/${script}.cjs`), `apps/api/scripts/${script}.ts`);
  }
  for (const script of ["close", "live", "replay", "run-chain", "story-check"]) {
    for (const folder of ["llm", "packages/model/scripts"]) assert.equal(found(`${folder}/${script}.cjs`), `packages/model/scripts/${script}.ts`);
  }
});

test("the commands the site's docs show still start the model's scripts", () => {
  const page = fs.readFileSync(path.join(ROOT, "apps/site/docs/llm.html"), "utf8");
  const shown = [...new Set([...page.matchAll(/\bnode (packages\/model\/\S+)/g)].map(([, script = ""]) => script))];
  const says = (script: string, ...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: "utf8" }).stderr;

  assert.deepEqual(shown.sort(), ["packages/model/scripts/run-chain.cjs", "packages/model/scripts/story-check.cjs"]);
  assert.match(says("packages/model/scripts/run-chain.cjs", "--keypair", "/no-such-key.json"), /no-such-key\.json/);
  assert.match(says("packages/model/scripts/story-check.cjs", "--pq-upgrade", "--turns", "1"), /--pq-upgrade needs --turns 2 or more/);
});

test("the server, its start script and a backup script still run from the old folder", { timeout: 60_000 }, async (t) => {
  const image = await oldPathImage();
  t.after(() => image.remove());
  const noChain = { SETTLEMENT_RPC_URL: "http://127.0.0.1:9" };

  const server = await image.run(process.execPath, ["apps/terminal/server.cjs"], noChain);
  const started = await image.run("sh", ["apps/terminal/deploy/start.sh"], noChain);
  const backup = await image.run(process.execPath, ["apps/terminal/scripts/story-backup.cjs", "--url", image.url]);

  assert.match(server.said, /SETTLEMENT_RPC_URL needs --keep-chain/);
  assert.match(started.said, /SETTLEMENT_RPC_URL needs --keep-chain/);
  assert.match(backup.said, /the server has no record of the story yet/);
  assert.deepEqual([server.code, started.code, backup.code], [1, 1, 0]);
});

test("nothing in the repo names the server by its old folder or commands", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter((f) => f && fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile());
  const inFolder = files.filter((f) => f.startsWith("apps/terminal/"));
  const naming = files.filter((f) => !MAY_NAME_THE_OLD_FOLDER.includes(f) && OLD_NAMES.test(fs.readFileSync(path.join(ROOT, f), "utf8")));

  assert.deepEqual({ inFolder, naming }, { inFolder: [], naming: [] });
});
