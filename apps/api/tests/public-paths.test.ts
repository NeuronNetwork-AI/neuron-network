import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const read = (file: string) => fs.readFileSync(path.join(import.meta.dirname, "../../..", file), "utf8");
const SERVED = /"(\/(?:feed|rpc|sync)[^"]*)"/g;

function passedOn(caddyfile: string): (url: string) => boolean {
  const listed = caddyfile.match(/^\s*@feed path (.+)$/m)?.[1];
  assert.ok(listed, "the Caddyfile lists no paths");
  const paths = listed.split(/\s+/);
  return (url) => paths.some((p) => (p.endsWith("*") ? url.startsWith(p.slice(0, -1)) : url === p));
}

test("the site passes on every address the terminal answers for readers and operators", () => {
  const isPassedOn = passedOn(read("apps/site/deploy/Caddyfile"));
  const inContract = Object.keys(JSON.parse(read("apps/api/contract/openapi.json")).paths);
  const inCode = [...read("apps/api/web/server.ts").matchAll(SERVED)].map(([, url = ""]) => url);
  const served = [...inCode, ...inContract];

  assert.ok(inCode.includes("/feed/health"), inCode.join(" "));
  assert.ok(served.includes("/feed/operators/mine"), served.join(" "));
  for (const url of ["/feed/picks", "/feed/models", "/rpc", "/rpc/info", "/sync/upload/{model}"]) assert.ok(inContract.includes(url), inContract.join(" "));
  assert.deepEqual(served.filter((url) => !isPassedOn(url)), []);
});
