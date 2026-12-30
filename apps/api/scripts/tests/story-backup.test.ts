import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { AppendLog } from "../../append-log/index.ts";

type Copied = { code: unknown; said: string };

function recordOf(t: TestContext, lines: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "story-backup-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "story.jsonl");
  const record = new AppendLog(file);
  for (let n = 1; n <= lines; n++) record.add({ type: "line", n, who: "max", line: `Woof ${n}!` });
  return { file, out: path.join(dir, "copy.jsonl"), head: record.head };
}

async function serve(t: TestContext, file: string, info: (() => object) | null): Promise<string> {
  const server = http.createServer((req, res) => {
    if (req.url === "/rpc/info") return info ? res.end(JSON.stringify({ record: info() })) : res.writeHead(502).end("down");
    if (!fs.existsSync(file)) return res.writeHead(404).end("{}");
    const all = fs.readFileSync(file);
    const from = Number(new URL(req.url ?? "", "http://x").searchParams.get("from"));
    res.writeHead(200, { "X-Story-Next": String(all.length), "X-Story-Size": String(all.length) }).end(all.subarray(from));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function backup(url: string, out: string): Promise<Copied> {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(import.meta.dirname, "../story-backup.ts"), "--url", url, "--out", out], (error, stdout, stderr) => resolve({ code: error ? error.code : 0, said: stdout + stderr }));
  });
}
const sameAs = (record: ReturnType<typeof recordOf>) => () => ({ bytes: fs.statSync(record.file).size, head: record.head });

test("a whole record is copied, checked and found to match the server's", async (t) => {
  const record = recordOf(t, 3);
  const url = await serve(t, record.file, sameAs(record));

  const r = await backup(url, record.out);

  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /3 lines \(turns 1 to 3\) and 0 passed turns; every entry follows the one before it/);
  assert.match(r.said, /the same as the server's/);
  assert.ok(fs.readFileSync(record.out).equals(fs.readFileSync(record.file)));
});

test("a record with a changed entry fails the check and exits 1", async (t) => {
  const record = recordOf(t, 3);
  fs.writeFileSync(record.file, fs.readFileSync(record.file, "utf8").replace("Woof 2!", "Meow 2!"));
  const url = await serve(t, record.file, null);

  const r = await backup(url, record.out);

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /did NOT check out/);
});

test("a server fingerprint that differs from the copy's exits 1", async (t) => {
  const record = recordOf(t, 2);
  const url = await serve(t, record.file, () => ({ bytes: fs.statSync(record.file).size, head: "0".repeat(64) }));

  const r = await backup(url, record.out);

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /the server's fingerprint is 0{64}/);
});

test("a server that can't give its fingerprint still leaves a checked copy", async (t) => {
  const record = recordOf(t, 2);
  const url = await serve(t, record.file, null);

  const r = await backup(url, record.out);

  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /2 lines/);
  assert.doesNotMatch(r.said, /the same as the server's/);
});

test("a server with no record says so and makes no copy", async (t) => {
  const record = recordOf(t, 0);
  const url = await serve(t, record.file, null);

  const r = await backup(url, record.out);

  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /the server has no record of the story yet/);
  assert.ok(!fs.existsSync(record.out));
});
