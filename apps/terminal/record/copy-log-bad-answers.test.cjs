"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { copyLog, outFile } = require("./copy-log.cjs");

async function copying(t, answer, have = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "copy-log-bad-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, "story.jsonl");
  if (have) fs.writeFileSync(out, have);
  const seen = { requests: 0 };
  const server = http.createServer((req, res) => {
    seen.requests += 1;
    answer(res, seen.requests);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const run = () => copyLog({ base: `http://127.0.0.1:${server.address().port}`, route: "/feed/story", header: "story", out, wait: 1 });
  return { run, out, seen };
}

const served = (next, size, body) => (res) => res.writeHead(200, { "X-Story-Next": next, "X-Story-Size": size }).end(body);

const WRONG = [
  ["names a next offset past what it sent", served("20", "20", "one\n")],
  ["names no next offset", (res) => res.writeHead(200).end("<html>a proxy's page</html>")],
  ["names a next offset that isn't a number", served("soon", "4", "one\n")],
];
for (const [what, answer] of WRONG) {
  test(`an answer that ${what} is refused and nothing is written`, { timeout: 5000 }, async (t) => {
    const copy = await copying(t, answer, "kept\n");

    await assert.rejects(copy.run(), /doesn't add up/);

    assert.equal(fs.readFileSync(copy.out, "utf8"), "kept\n");
  });
}

test("a server that fails is an error naming its status, and the copy stays", { timeout: 5000 }, async (t) => {
  const copy = await copying(t, (res) => res.writeHead(500).end(), "kept\n");

  await assert.rejects(copy.run(), /\/feed\/story answered 500/);

  assert.equal(fs.readFileSync(copy.out, "utf8"), "kept\n");
});

test("an answer with nothing in it ends the copy even when the server says there is more", { timeout: 5000 }, async (t) => {
  const copy = await copying(t, served("5", "900", ""), "kept\n");

  const r = await copy.run();

  assert.deepEqual(r, { before: 5, have: 5 });
  assert.equal(copy.seen.requests, 1);
});

test("turned away six times in a row, the seventh answer is still taken", { timeout: 5000 }, async (t) => {
  const copy = await copying(t, (res, n) => (n <= 6 ? res.writeHead(429).end() : served("4", "4", "one\n")(res)));

  const r = await copy.run();

  assert.deepEqual(r, { before: 0, have: 4 });
});

test("turned away a seventh time, it gives up", { timeout: 5000 }, async (t) => {
  const copy = await copying(t, (res) => res.writeHead(429).end());

  await assert.rejects(copy.run(), /answered 429/);

  assert.equal(copy.seen.requests, 7);
});

test("a new copy can be read only by its owner", { timeout: 5000 }, async (t) => {
  const copy = await copying(t, served("4", "4", "one\n"));

  await copy.run();

  assert.equal(fs.statSync(copy.out).mode & 0o777, 0o600);
});

test("an --out that starts with a tilde is under the home directory", (t) => {
  const argv = process.argv;
  t.after(() => (process.argv = argv));
  process.argv = ["node", "story-backup.cjs", "--out", "~/copies/story.jsonl"];

  const out = outFile("elsewhere.jsonl");

  assert.equal(out, path.join(os.homedir(), "copies", "story.jsonl"));
});
