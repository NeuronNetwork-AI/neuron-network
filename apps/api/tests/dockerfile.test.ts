import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "../../..");

/** The repo's own files `file` loads, and theirs, as paths from the repo root. */
function loaded(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, target = ""] of fs.readFileSync(path.join(root, file), "utf8").matchAll(/(?:require\(|\bfrom |\bimport )"(\.\.?\/[^"]+)"/g)) {
    let next = path.posix.normalize(path.posix.join(path.posix.dirname(file), target));
    if (!/\.(cjs|js|json|ts)$/.test(next)) next += fs.existsSync(path.join(root, `${next}.cjs`)) ? ".cjs" : ".js";
    loaded(next, seen);
  }
  return seen;
}

const lines = fs.readFileSync(path.join(root, "deploy/terminal/Dockerfile"), "utf8").replaceAll("\\\n", "").split("\n");
const copied = lines.filter((line) => line.startsWith("COPY ")).flatMap((line) => line.split(/\s+/).slice(1));
const isCopied = (f: string) => copied.some((c) => path.matchesGlob(f, c) || f.startsWith(`${c}/`));

test("the server's image holds every file the terminal loads", () => {
  const files = [...loaded("apps/api/server.ts")];
  assert.ok(files.includes("apps/api/web/index.ts") && files.includes("packages/lane-client/lane.cjs"), files.join(" "));
  assert.deepStrictEqual(files.filter((f) => !isCopied(f)), []);
});

test("every script the image links at its old path is one it holds", () => {
  const linked = lines.filter((line) => line.includes("ln -s")).flatMap((line) => [...line.matchAll(/ \.\.\/(\S+\.(?:cjs|ts))(?= )/g)].map(([, file = ""]) => file));
  const scripts = ["close", "live", "replay", "run-chain", "story-check"].map((name) => `packages/model/scripts/${name}.cjs`);
  assert.deepStrictEqual(["apps/api/server.ts", ...scripts].filter((f) => !linked.includes(f)), []);
  assert.deepStrictEqual(linked.filter((f) => !fs.existsSync(path.join(root, f)) || !isCopied(f)), []);
});
