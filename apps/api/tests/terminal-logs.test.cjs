"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const LOGS = [
  ["/feed/ask", "TERMINAL_ASKS", '{"type":"ask"}\n'],
  ["/feed/story", "TERMINAL_STORY", '{"type":"line"}\n'],
  ["/feed/picks", "TERMINAL_PICKS", '{"type":"picks"}\n'],
  ["/feed/profiles", "TERMINAL_PROFILES", '{"type":"profile"}\n'],
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-logs-"));
process.env.PORT = "0";
for (const [, setting, text] of LOGS) {
  process.env[setting] = path.join(dir, `${setting}.jsonl`);
  fs.writeFileSync(process.env[setting], text);
}
const { serveFeed } = require("../server.cjs");

let server;
before(async () => {
  const node = "http://127.0.0.1:9";
  server = serveFeed(() => ({}), () => ({ status: "ok" }), { url: () => node, node: () => ({ connection: {} }), info: () => ({}) });
  if (!server.listening) await once(server, "listening");
});
after(() => {
  server.close();
  server.closeAllConnections();
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const [at, , text] of LOGS) {
  test(`${at} gives its own log and no other, while its feature is closed`, { timeout: 20_000 }, async () => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}${at}`);

    assert.deepEqual([answer.status, await answer.text()], [200, text]);
  });
}
