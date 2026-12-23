"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const read = (file) => fs.readFileSync(path.join(__dirname, "../../..", file), "utf8");
const FEATURES = "apps/api";
const SERVED = /(?:url(?: === |\.startsWith\()|\b(?:path|under): )"(\/(?:feed|rpc|sync)[^"]*)"/g;

const routeFiles = () => fs.readdirSync(path.join(__dirname, "../../..", FEATURES)).map((f) => `${FEATURES}/${f}/routes.cjs`).filter((f) => fs.existsSync(path.join(__dirname, "../../..", f)));

function passedOn(caddyfile) {
  const paths = caddyfile.match(/^\s*@feed path (.+)$/m)[1].split(/\s+/);
  return (url) => paths.some((p) => (p.endsWith("*") ? url.startsWith(p.slice(0, -1)) : url === p));
}

test("the site passes on every address the terminal answers for readers and operators", () => {
  const isPassedOn = passedOn(read("apps/site/deploy/Caddyfile"));
  const inContract = Object.keys(JSON.parse(read("apps/api/contract/openapi.json")).paths);
  const inCode = ["apps/api/server.cjs", ...routeFiles()].flatMap((file) => [...read(file).matchAll(SERVED)].map(([, url]) => url));
  const served = [...inCode, ...inContract];

  assert.ok(served.includes("/feed/operators/mine"), served.join(" "));
  for (const url of ["/feed/picks", "/feed/models", "/rpc", "/rpc/info", "/sync/upload/{model}"]) assert.ok(inContract.includes(url), inContract.join(" "));
  assert.deepEqual(served.filter((url) => !isPassedOn(url)), []);
});
