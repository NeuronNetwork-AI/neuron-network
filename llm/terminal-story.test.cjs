"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-terminal-story-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
process.env.PORT = "0";
process.env.TERMINAL_STATE = path.join(dir, "state.json");
delete process.env.STORY_PAGES;
for (const name of ["asks", "story", "pages"]) fs.writeFileSync(path.join(dir, `${name}.jsonl`), `{"log":"${name}"}\n`);
const { serveFeed } = require("./terminal.cjs");

test("the server gives the story its logs beside the saved state, and hides the pages' log while pages are off", { timeout: 20_000 }, async (t) => {
  const node = "http://127.0.0.1:9";
  const server = serveFeed(() => ({}), () => ({ status: "ok" }), { url: () => node, node: () => ({ connection: {} }), info: () => ({}) });
  if (!server.listening) await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await (await fetch(`${url}/feed/ask`)).text(), '{"log":"asks"}\n');
  assert.equal(await (await fetch(`${url}/feed/story`)).text(), '{"log":"story"}\n');
  assert.equal((await fetch(`${url}/feed/pages`)).status, 404);
});
