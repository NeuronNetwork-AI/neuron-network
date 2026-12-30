import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO = path.join(import.meta.dirname, "../../..");
const DOCKERFILES = ["deploy/terminal/Dockerfile", "deploy/checkup/Dockerfile", "deploy/site/Dockerfile", "apps/chain/deploy/operator/Dockerfile"];

function copiedFromTheRepo(dockerfile: string): string[] {
  const lines = fs.readFileSync(path.join(REPO, dockerfile), "utf8").replaceAll("\\\n", "").split("\n");
  const copies = lines.filter((line) => line.startsWith("COPY ") && !line.startsWith("COPY --from="));
  return copies.flatMap((line) => line.split(/\s+/).slice(1, -1));
}

test("every path a Dockerfile copies from the repo exists", () => {
  const copied = DOCKERFILES.map((dockerfile): [string, string[]] => [dockerfile, copiedFromTheRepo(dockerfile)]);

  const missing = copied.flatMap(([dockerfile, sources]) => sources.filter((source) => !fs.existsSync(path.join(REPO, source))).map((source) => `${dockerfile}: ${source}`));

  assert.deepEqual(copied.filter(([, sources]) => sources.length === 0), []);
  assert.deepEqual(missing, []);
});
