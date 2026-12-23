import assert from "node:assert/strict";
import fs from "node:fs";
import http, { type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { Transcript, arg, check, copyLog, outFile } from "./index.ts";

const LIMIT = { timeout: 5000 };

function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "copy-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function listen(t: TestContext, answer: (res: ServerResponse, from: number, request: number) => void) {
  const seen = { requests: 0 };
  const server = http.createServer((req, res) => {
    seen.requests += 1;
    answer(res, Number(new URL(req.url ?? "", "http://x").searchParams.get("from")), seen.requests);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

function sendPart(res: ServerResponse, file: string, from: number): void {
  if (!fs.existsSync(file)) return void res.writeHead(404).end("{}");
  const all = fs.readFileSync(file);
  if (from > all.length) return void res.writeHead(416).end(JSON.stringify({ message: `The log is ${all.length} bytes long.` }));
  const part = all.subarray(from, from + 300);
  const end = part.lastIndexOf(10) + 1;
  res.writeHead(200, { "X-Story-Next": String(from + end), "X-Story-Size": String(all.length) }).end(part.subarray(0, end));
}

const grow = (log: Transcript, from: number, to: number): void => {
  for (let n = from; n <= to; n++) log.add({ type: "line", n, who: "max", line: `Woof number ${n}!` });
};

async function serve(t: TestContext) {
  const dir = scratch(t);
  const file = path.join(dir, "story.jsonl");
  const out = path.join(dir, "copy", "story.jsonl");
  const { base, seen } = await listen(t, (res, from) => sendPart(res, file, from));
  return { file, out, seen, copy: () => copyLog({ base, route: "/feed/story", header: "story", out, wait: 1 }) };
}

async function answering(t: TestContext, answer: (res: ServerResponse, request: number) => void, have = "") {
  const out = path.join(scratch(t), "story.jsonl");
  if (have) fs.writeFileSync(out, have);
  const { base, seen } = await listen(t, (res, _, request) => answer(res, request));
  return { out, seen, copy: () => copyLog({ base, route: "/feed/story", header: "story", out, wait: 1 }) };
}

const served = (next: string, size: string, body: string) => (res: ServerResponse) => void res.writeHead(200, { "X-Story-Next": next, "X-Story-Size": size }).end(body);
const busy = (res: ServerResponse) => void res.writeHead(429).end("{}");

test("a copy is fetched in parts and is the same file", LIMIT, async (t) => {
  const { file, out, seen, copy } = await serve(t);
  const log = new Transcript(file);
  grow(log, 1, 40);

  const result = await copy();

  assert.deepEqual(result, { before: 0, have: log.info().bytes });
  assert.ok(seen.requests > 10, "it took many requests");
  assert.ok(fs.readFileSync(out).equals(fs.readFileSync(file)));
  assert.deepEqual([check(out).problems, check(out).head], [[], log.info().head]);
});

test("later copies fetch only what is new, in one request when nothing is", LIMIT, async (t) => {
  const { file, out, seen, copy } = await serve(t);
  const log = new Transcript(file);
  grow(log, 1, 5);
  const { have } = await copy();
  seen.requests = 0;

  const unchanged = await copy();
  const requests = seen.requests;
  grow(log, 6, 9);
  const grown = await copy();

  assert.deepEqual([unchanged, requests], [{ before: have, have }, 1]);
  assert.deepEqual(grown, { before: have, have: log.info().bytes });
  assert.ok(fs.readFileSync(out).equals(fs.readFileSync(file)));
});

test("with no log on the server and no copy yet, there is nothing to copy", LIMIT, async (t) => {
  const { out, copy } = await serve(t);

  const result = await copy();

  assert.deepEqual(result, { before: 0, have: 0, none: true });
  assert.equal(fs.existsSync(out), false);
});

test("shorter logs on the server never shorten the copy", LIMIT, async (t) => {
  const { file, out, copy } = await serve(t);
  grow(new Transcript(file), 1, 6);
  const { have } = await copy();
  const kept = fs.readFileSync(out);
  fs.writeFileSync(file, "");
  grow(new Transcript(file), 1, 2);

  const result = await copy();

  assert.deepEqual(result, { before: have, have, shorter: `The log is ${fs.statSync(file).size} bytes long.` });
  assert.ok(fs.readFileSync(out).equals(kept));
});

for (const [status, what] of [[404, "gone"], [500, "failing"]] as const) {
  test(`${what} logs on the server are an error naming the status, and the copy stays`, LIMIT, async (t) => {
    const { out, copy } = await answering(t, (res) => void res.writeHead(status).end("{}"), "kept\n");

    await assert.rejects(copy(), { message: new RegExp(`/feed/story answered ${status}$`) });

    assert.equal(fs.readFileSync(out, "utf8"), "kept\n");
  });
}

const WRONG: [string, (res: ServerResponse) => void][] = [
  ["a next offset past what was sent", served("20", "20", "one\n")],
  ["no next offset", (res) => void res.writeHead(200).end("<html>a proxy's page</html>")],
  ["a next offset that isn't a number", served("soon", "4", "one\n")],
];
for (const [what, answer] of WRONG) {
  test(`answers with ${what} are refused and nothing is written`, LIMIT, async (t) => {
    const { out, copy } = await answering(t, answer, "kept\n");

    await assert.rejects(copy(), { message: "the server's answer doesn't add up; nothing was written" });

    assert.equal(fs.readFileSync(out, "utf8"), "kept\n");
  });
}

test("nothing in an answer ends the copy, even when the server says there is more", LIMIT, async (t) => {
  const { seen, copy } = await answering(t, served("5", "900", ""), "kept\n");

  const result = await copy();

  assert.deepEqual(result, { before: 5, have: 5 });
  assert.equal(seen.requests, 1);
});

test("turned away six times for asking too fast, it takes the seventh answer", LIMIT, async (t) => {
  const { out, copy } = await answering(t, (res, request) => (request <= 6 ? busy(res) : served("4", "4", "one\n")(res)));

  const result = await copy();

  assert.deepEqual(result, { before: 0, have: 4 });
  assert.equal(fs.readFileSync(out, "utf8"), "one\n");
});

test("refused a seventh time, it gives up", LIMIT, async (t) => {
  const { seen, copy } = await answering(t, busy);

  await assert.rejects(copy(), /answered 429/);

  assert.equal(seen.requests, 7);
});

test("private: a new copy and its folder can be read only by their owner", LIMIT, async (t) => {
  const { file, out, copy } = await serve(t);
  grow(new Transcript(file), 1, 1);

  await copy();

  assert.deepEqual([fs.statSync(out).mode & 0o777, fs.statSync(path.dirname(out)).mode & 0o777], [0o600, 0o700]);
});

test("options come from the command line, or fall back when left out", (t) => {
  const { argv } = process;
  t.after(() => (process.argv = argv));
  process.argv = ["node", "story-backup.cjs", "--out", "~/copies/story.jsonl", "--url"];

  assert.equal(arg("out", "x"), "~/copies/story.jsonl");
  assert.equal(arg("url", "https://example.com"), "https://example.com");
  assert.equal(outFile("elsewhere.jsonl"), path.join(os.homedir(), "copies", "story.jsonl"));
  process.argv = ["node", "story-backup.cjs"];
  assert.equal(outFile("elsewhere.jsonl"), path.join(os.homedir(), "elsewhere.jsonl"));
});
