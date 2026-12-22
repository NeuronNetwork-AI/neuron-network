"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const SERVED = /url(?: === |\.startsWith\()"(\/(?:feed|rpc|sync)[^"]*)"/g;

function passedOn(caddyfile) {
  const paths = caddyfile.match(/^\s*@feed path (.+)$/m)[1].split(/\s+/);
  return (url) => paths.some((p) => (p.endsWith("*") ? url.startsWith(p.slice(0, -1)) : url === p));
}

test("the site passes on every address the terminal answers for readers and operators", () => {
  const isPassedOn = passedOn(read("deploy/site/Caddyfile"));
  const served = [...read("llm/terminal.cjs").matchAll(SERVED)].map(([, url]) => url);

  assert.ok(served.includes("/feed/operators/mine"), served.join(" "));
  assert.deepEqual(served.filter((url) => !isPassedOn(url)), []);
});
