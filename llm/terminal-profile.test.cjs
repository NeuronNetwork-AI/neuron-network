"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-terminal-profile-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
process.env.PORT = "0";
process.env.SITE_URL = "https://site.test/";
process.env.TERMINAL_PROFILES = path.join(dir, "profiles.jsonl");
fs.writeFileSync(process.env.TERMINAL_PROFILES, '{"a":1}\n');
const { serveFeed } = require("./terminal.cjs");

test("the server gives profiles the log and the site its settings name", async (t) => {
  const node = "http://127.0.0.1:9";
  const server = serveFeed(() => ({}), () => ({ status: "ok" }), { url: () => node, node: () => ({ connection: {} }), info: () => ({}) });
  if (!server.listening) await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await (await fetch(`${url}/feed/profiles`)).text(), '{"a":1}\n');
  assert.equal((await fetch(`${url}/feed/share/${WALLET}`, { redirect: "manual" })).headers.get("location"), "https://site.test/story/");
});
