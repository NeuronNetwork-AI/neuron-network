import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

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
});

test("nothing in the repo names the server by its old folder or commands", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter((f) => f && fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile());
  const inFolder = files.filter((f) => f.startsWith("apps/terminal/"));
  const naming = files.filter((f) => !MAY_NAME_THE_OLD_FOLDER.includes(f) && OLD_NAMES.test(fs.readFileSync(path.join(ROOT, f), "utf8")));

  assert.deepEqual({ inFolder, naming }, { inFolder: [], naming: [] });
});
