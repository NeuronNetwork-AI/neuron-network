import test, { after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair, PublicKey, Transaction, ComputeBudgetProgram } from "@solana/web3.js";
import { found } from "../../../../../tests/shared/found.ts";
import { connectionTo, FakeSolana } from "../../tests/fixtures/solana.ts";
import { GRACE_MS, HOUR_MS, MAX_TEXT_LEN, cutPage, pageOfRange } from "../cutting.ts";
import { CHUNK, ZERO, textHash, nextHead } from "../hashes.ts";
import { headerBytes, parseHeader } from "../header.ts";
import { hostOf, loadKey } from "../opening.ts";
import { Pages } from "../posting.ts";
import type { PagesParts } from "../posting.ts";
import { PROGRAM_ID, RECORD_LEN, decodeIx, disc, ix, parseRecord, recordPda } from "../program.ts";
import { readEntries, seek } from "../record-file.ts";
import type { ReadEntry } from "../record-file.ts";
import { parseText, textLine } from "../text.ts";
import type { StoredEntry } from "../text.ts";
import { AppendLog, checkLog } from "../../../append-log/index.ts";
import { accountAgainstFile, headBefore } from "../../../scripts/pages-file.ts";
import { checkSteps } from "../../../scripts/pages-reading.ts";
import type { RecordState } from "../../../scripts/pages-replay.ts";


const T0 = Date.parse("2026-12-06T00:49:41.000Z");
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const stateOf = (solana: FakeSolana) => solana.state as RecordState;

const folders: string[] = [];
after(() => folders.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function tmp(name = "story.jsonl") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-pages-"));
  folders.push(dir);
  return path.join(dir, name);
}
function record() {
  const clock = { t: T0 };
  const file = tmp();
  const t = new AppendLog(file, () => clock.t);
  let n = 97_930;
  const add = {
    start: () => t.add({ chain: 2, type: "start", genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B", program: "978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM", model: { name: "smollm2-360m-instruct", sha256: "b2cabb8a" }, system: "You write a story.", next: n + 1 }),
    chapter: (chapter: number, opening: string) => t.add({ chain: 2, type: "chapter", chapter, opening }),
    line: (who: string, line: string, extra: object = {}) => t.add({ chain: 2, type: "line", n: ++n, who, kind: "speech", question: "What happens next?", line, raw: line, seed: 7, slots: [n * 10, n * 10 + 3], promptTx: "tx", ...extra }),
    pass: (who: string) => t.add({ chain: 2, type: "pass", n: ++n, who, question: "Then what?", dropped: ["empty", "empty", "empty"], slots: [n * 10, n * 10 + 5] }),
  };
  return { file, clock, add, t, turn: () => n };
}
function threeHours() {
  const r = record();
  r.add.start();
  r.add.chapter(6088, "The next day,");
  r.add.line("narrator", "The friends went out to play.");
  r.clock.t += 60_000;
  r.add.line("lily", "Look at the stars!");
  r.clock.t = T0 + HOUR_MS;
  r.add.line("ben", "Let us build a castle.");
  r.add.pass("max");
  r.add.line("max", "Woof!");
  r.clock.t = T0 + 2 * HOUR_MS;
  r.add.line("narrator", "They all laughed.");
  return r;
}

function poster(file: string, clock: { t: number }, extra: Partial<PagesParts> = {}) {
  const recorder = Keypair.generate();
  const solana = new FakeSolana(recorder);
  const said: string[] = [];
  const p = new Pages({ file, connection: connectionTo(solana), recorder, now: () => clock.t, say: (m) => said.push(m), pause: async () => {}, ...extra });
  return { p, solana, said, recorder };
}

test("each entry becomes one line of text, and only the story goes in", () => {
  assert.strictEqual(textLine({ type: "start", chain: 2, genesis: "GEN", program: "PROG", model: { name: "m", sha256: "ff" }, system: "secret prompt", next: 97931 }), "S\t2\tGEN\tPROG\tm\tff\t97931");
  assert.strictEqual(textLine({ type: "chapter", chapter: 6088, opening: "The next day,", sofar: "Earlier." }), "C\t6088\tThe next day,");
  const line = textLine({ type: "line", n: 97931, who: "lily", line: "Look at\tthe\nstars!", raw: '"Look," says Lily.', question: "What does Lily say?", ask: { by: "WALLET", text: "a reader's question" }, promptTx: "TX", seed: 5 });
  assert.strictEqual(line, "L\t97931\tlily\tLook at the stars!");
  assert.strictEqual(textLine({ type: "pass", n: 97932, who: "max", question: "Then what?" }), "P\t97932\tmax");
  assert.strictEqual(textLine({ type: "line", n: 5, who: "guest", name: "Pip", line: "Hello!", guest: { wallet: "WALLET" } }), "L\t5\tPip\tHello!");
  assert.strictEqual(textLine({ type: "later-kind", n: 1 }), "X\tlater-kind");
  assert.strictEqual(textLine(null), "X\t");
  for (const hidden of ["WALLET", "reader's question", "secret prompt", "What does Lily say", "TX"]) assert.ok(!line.includes(hidden) && !textLine({ type: "start", system: "secret prompt" }).includes(hidden));
});

test("a page's text reads back as the story", () => {
  const r = threeHours();
  const page = found(cutPage(r.file, { index: 0, offset: 0 }, r.clock.t));
  assert.deepStrictEqual(parseText(page.text), [
    { type: "start", chain: "2", genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B", program: "978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM", model: "smollm2-360m-instruct", sha256: "b2cabb8a", next: "97931" },
    { type: "chapter", chapter: 6088, opening: "The next day," },
    { type: "line", n: 97931, who: "narrator", line: "The friends went out to play." },
    { type: "line", n: 97932, who: "lily", line: "Look at the stars!" },
  ]);
});

test("the hashes are the program's (the same values are in its own tests)", () => {
  const text = Buffer.from(Array.from({ length: 2000 }, (_, i) => i % 251));
  const th = textHash(text);
  assert.strictEqual(hex(th), "72be2ea4e6ab1b622b6faad9149aa547cbce61733a3a0a4739b1fc4112e44b99");
  const header = { index: 3, firstEntry: 100, lastEntry: 389, prevRecordHead: Buffer.alloc(32, 1), recordHead: Buffer.alloc(32, 2), firstTurn: 97931, lastTurn: 98200, lines: 270, chainSlot: 2107912, fromTs: 1796000000, toTs: 1796003599, textLen: 22307 };
  assert.strictEqual(hex(nextHead(ZERO, header, th)), "1ec0be70d5bb318a1859535140381e16148fe22b8c165148ba5f7a1f041cd08d");
  assert.strictEqual(headerBytes(header).length, 136);
  assert.deepStrictEqual(parseHeader(headerBytes(header)), header);
  assert.strictEqual(hex(textHash(text, 0)), hex(ZERO));
  assert.strictEqual(hex(textHash(text, 1800)), hex(textHash(text.subarray(0, 1800))));
  assert.notStrictEqual(hex(textHash(text, 900)), hex(th));
});

test("the instructions are the ones the program's IDL names", () => {
  const idl = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../../../..", "packages", "sdk", "idl", "neuron_record.json"), "utf8"));
  assert.strictEqual(idl.address, PROGRAM_ID.toBase58());
  for (const i of idl.instructions) assert.deepStrictEqual([...disc(i.name)], i.discriminator, i.name);
  const constant = (name: string) => idl.constants.find((c: { name: string }) => c.name === name).value;
  assert.strictEqual(Number(constant("CHUNK")), CHUNK);
  assert.strictEqual(Number(constant("MAX_TEXT_LEN")), MAX_TEXT_LEN);
  const record = idl.accounts.find((a: { name: string }) => a.name === "StoryRecord");
  assert.deepStrictEqual([...crypto.createHash("sha256").update("account:StoryRecord").digest().subarray(0, 8)], record.discriminator);
});

test("an instruction reads back as what was sent, and the biggest one fits a transaction", () => {
  const recorder = Keypair.generate();
  const record = recordPda(1);
  const header = { index: 0, firstEntry: 0, lastEntry: 3, prevRecordHead: ZERO, recordHead: Buffer.alloc(32, 9), firstTurn: 1, lastTurn: 2, lines: 2, chainSlot: 44, fromTs: 10, toTs: 20, textLen: 1000 };
  assert.deepStrictEqual(decodeIx(ix.openPage(PROGRAM_ID, record, recorder.publicKey, header).data), { name: "open_page", header });
  const piece = Buffer.alloc(CHUNK, 0x41);
  const write = ix.writeText(PROGRAM_ID, record, recorder.publicKey, 7, 1800, piece);
  assert.deepStrictEqual(decodeIx(write.data), { name: "write_text", index: 7, offset: 1800, bytes: piece });
  assert.deepStrictEqual(decodeIx(ix.closePage(PROGRAM_ID, record, recorder.publicKey, 7).data), { name: "close_page", index: 7 });
  assert.deepStrictEqual(decodeIx(ix.abandonPage(PROGRAM_ID, record, recorder.publicKey, 7).data), { name: "abandon_page", index: 7 });
  assert.strictEqual(decodeIx(Buffer.alloc(40)), null);
  const tx = new Transaction({ feePayer: recorder.publicKey, blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 });
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 }), write);
  tx.sign(recorder);
  assert.ok(tx.serialize().length <= 1232, `${tx.serialize().length} bytes`);
});

test("the record's account is read by its offsets", () => {
  const recorder = Keypair.generate();
  const solana = new FakeSolana(recorder);
  solana.state.pageCount = 4;
  solana.state.nextEntry = 390;
  solana.state.recordHead = Buffer.alloc(32, 6);
  solana.state.head = Buffer.alloc(32, 7);
  solana.state.textBytes = 88_000;
  solana.state.open = true;
  solana.state.page = { index: 4, firstEntry: 390, lastEntry: 700, prevRecordHead: Buffer.alloc(32, 6), recordHead: Buffer.alloc(32, 8), firstTurn: 1, lastTurn: 9, lines: 300, chainSlot: 5, fromTs: 1, toTs: 2, textLen: 5000 };
  solana.state.written = 1800;
  solana.state.textHash = Buffer.alloc(32, 13);
  const s = parseRecord(solana.account());
  assert.ok(s.recorder.equals(recorder.publicKey));
  assert.deepStrictEqual([s.id, s.pageCount, s.nextEntry, s.textBytes, s.open, s.written], [1, 4, 390, 88_000, true, 1800]);
  assert.deepStrictEqual(s.page, solana.state.page);
  assert.strictEqual(hex(s.recordHead), hex(Buffer.alloc(32, 6)));
  assert.strictEqual(hex(s.head), hex(Buffer.alloc(32, 7)));
  assert.strictEqual(hex(s.textHash), hex(Buffer.alloc(32, 13)));
  assert.throws(() => parseRecord(Buffer.alloc(RECORD_LEN)), /not a story's record/);
  assert.throws(() => parseRecord(Buffer.alloc(10)), /bytes/);
});

test("every line of the file is an entry with a number, and a part-written one isn't", () => {
  const r = threeHours();
  fs.appendFileSync(r.file, "not json\n");
  fs.appendFileSync(r.file, '{"type":"line","n":1');
  const seen: ReadEntry[] = [];
  readEntries(r.file, { index: 0, offset: 0 }, (it) => void seen.push(it));
  assert.strictEqual(seen.length, 9);
  assert.deepStrictEqual(seen.map((it) => it.index), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(found(seen[8]).entry, null);
  assert.strictEqual(hex(found(seen[7]).hash), r.t.head);
  assert.strictEqual(seen[1]?.entry?.prev, hex(found(seen[0]).hash));
  const at3 = found(seek(r.file, { index: 0, offset: 0 }, 3));
  assert.strictEqual(at3.offset, seen[2]?.end);
  assert.deepStrictEqual(seek(r.file, at3, 5), { index: 5, offset: seen[4]?.end });
  assert.deepStrictEqual(seek(r.file, at3, 1), { index: 1, offset: seen[0]?.end });
  assert.deepStrictEqual(seek(r.file, at3, 9), { index: 9, offset: seen[8]?.end });
  assert.strictEqual(seek(r.file, at3, 10), null);
  const from5: number[] = [];
  readEntries(r.file, found(seek(r.file, at3, 5)), (it) => from5.push(it.index) < 2);
  assert.deepStrictEqual(from5, [5, 6]);
});

test("a page is one clock hour of entries, cut once the hour is over", () => {
  const r = threeHours();
  const start = { index: 0, offset: 0 };
  const first = found(cutPage(r.file, start, r.clock.t));
  assert.deepStrictEqual([first.header.firstEntry, first.header.lastEntry, first.header.lines, first.header.firstTurn, first.header.lastTurn], [0, 3, 2, 97_931, 97_932]);
  assert.strictEqual(first.header.chainSlot, 97_932 * 10 + 3);
  assert.strictEqual(first.header.fromTs, T0 / 1000);
  assert.strictEqual(first.header.toTs, T0 / 1000 + 60);
  assert.strictEqual(first.header.textLen, first.text.length);
  assert.strictEqual(first.next.index, 4);
  const second = found(cutPage(r.file, first.next, r.clock.t));
  assert.deepStrictEqual([second.header.firstEntry, second.header.lastEntry, second.header.lines, second.header.firstTurn, second.header.lastTurn], [4, 6, 2, 97_933, 97_935]);
  let following = null as StoredEntry | null;
  readEntries(r.file, second.next, (it) => ((following = it.entry), false));
  assert.strictEqual(hex(second.header.recordHead), found(following).prev);
  const hourEnd = (Math.floor(r.clock.t / HOUR_MS) + 1) * HOUR_MS;
  assert.strictEqual(cutPage(r.file, second.next, r.clock.t), null);
  assert.strictEqual(cutPage(r.file, second.next, hourEnd + GRACE_MS - 1), null);
  const third = found(cutPage(r.file, second.next, hourEnd + GRACE_MS));
  assert.deepStrictEqual([third.header.firstEntry, third.header.lastEntry, third.header.lines], [7, 7, 1]);
  assert.strictEqual(cutPage(r.file, third.next, hourEnd + GRACE_MS), null);
  const again = found(pageOfRange(r.file, start, 4, 6));
  assert.deepStrictEqual(again.header, second.header);
  assert.ok(again.text.equals(second.text));
  assert.strictEqual(pageOfRange(r.file, start, 4, 20), null);
});

test("the pages on Solana are the whole file, in order, each one linked to the last", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(), 2);
  assert.strictEqual(solana.state.pageCount, 2);
  assert.strictEqual(solana.state.nextEntry, 7);
  assert.strictEqual(await p.catchUp(), 0);
  r.clock.t = T0 + 3 * HOUR_MS + GRACE_MS;
  assert.strictEqual(await p.catchUp(), 1);
  assert.strictEqual(hex(solana.state.recordHead), checkLog(r.file).head);
  const lines = solana.pages.flatMap((pg) => parseText(pg.text)).filter((l) => l.type === "line");
  assert.deepStrictEqual(lines.map((l) => l.line), ["The friends went out to play.", "Look at the stars!", "Let us build a castle.", "Woof!", "They all laughed."]);
  let head: Buffer = ZERO;
  for (const pg of solana.pages) head = nextHead(head, pg.header, textHash(pg.text));
  assert.strictEqual(hex(solana.state.head), hex(head));
  assert.deepStrictEqual(solana.pages.map((pg) => pg.header.index), [0, 1, 2]);
  assert.deepStrictEqual(p.info().last?.entries, [7, 7]);
  assert.strictEqual(p.info().posted, 3);
});

test("a long page goes out in pieces of 900 bytes, in order", async () => {
  const r = record();
  r.add.start();
  for (let i = 0; i < 60; i++) r.add.line("narrator", `Line ${i}: ` + "the friends walked on and on. ".repeat(2));
  r.clock.t = T0 + HOUR_MS;
  r.add.line("lily", "A new hour.");
  const log = tmp("pages.jsonl");
  const { p, solana } = poster(r.file, r.clock, { log });
  assert.strictEqual(await p.catchUp(), 1);
  const { text } = found(solana.pages[0]);
  const pieces = Math.ceil(text.length / CHUNK);
  assert.ok(pieces > 4);
  assert.deepStrictEqual(solana.sent, ["open_page", ...Array(pieces).fill("write_text"), "close_page"]);
  const noted = JSON.parse(fs.readFileSync(log, "utf8").trim());
  assert.strictEqual(noted.page, 0);
  assert.strictEqual(noted.bytes, text.length);
  assert.strictEqual(noted.transactions.length, pieces + 2);
  assert.strictEqual(noted.textHash, hex(textHash(text)));
  assert.strictEqual(noted.head, hex(solana.state.head));
});

test("a send that goes wrong is picked up from where Solana says the page is", async () => {
  const r = record();
  r.add.start();
  for (let i = 0; i < 60; i++) r.add.line("narrator", `Line ${i}: ` + "the friends walked on and on. ".repeat(2));
  r.clock.t = T0 + HOUR_MS;
  r.add.line("lily", "A new hour.");
  const { p, solana } = poster(r.file, r.clock);
  solana.fail = ["lost", undefined, "dropped", "lost"];
  assert.strictEqual(await p.catchUp(), 1);
  const whole = found(cutPage(r.file, { index: 0, offset: 0 }, r.clock.t));
  assert.ok(solana.pages[0]?.text.equals(whole.text));
  assert.strictEqual(solana.sent.filter((n) => n === "open_page").length, 1);
  assert.strictEqual(solana.sent.filter((n) => n === "write_text").length, Math.ceil(whole.text.length / CHUNK));
});

test("a transaction Solana says nothing about is given up on, and the page carries on from the record", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  solana.unseen = true;
  await assert.rejects(p.send(ix.abandonPage(PROGRAM_ID, solana.record, p.recorder.publicKey, 0)), /NoOpenPage/);
  const before = solana.asked;
  assert.strictEqual(await p.catchUp(1), 1);
  assert.ok(solana.asked - before >= 5 * 3, "it kept asking until the blockhash ran out");
  assert.strictEqual(solana.state.pageCount, 1);
  assert.deepStrictEqual(solana.sent, ["open_page", "write_text", "close_page"]);
  solana.unseen = false;
  solana.getSignatureStatuses = async (sigs) => ({ value: sigs.map(() => ({ confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: 6003 }] } })) });
  const next = found(cutPage(r.file, found(seek(r.file, { index: 0, offset: 0 }, solana.state.nextEntry)), r.clock.t));
  const header = { ...next.header, index: 1, prevRecordHead: solana.state.recordHead };
  await assert.rejects(p.send(ix.openPage(PROGRAM_ID, solana.record, p.recorder.publicKey, header)), /failed: .*6003/);
});

test("a page left open by a stop is finished by the next start", async () => {
  const r = record();
  r.add.start();
  for (let i = 0; i < 60; i++) r.add.line("narrator", `Line ${i}: ` + "the friends walked on and on. ".repeat(2));
  r.clock.t = T0 + HOUR_MS;
  r.add.line("lily", "A new hour.");
  const first = poster(r.file, r.clock);
  first.solana.fail = [undefined, undefined, undefined, undefined, ...Array(12).fill("dropped")];
  await assert.rejects(first.p.catchUp());
  assert.strictEqual(first.solana.state.open, true);
  assert.strictEqual(first.solana.state.written, 3 * CHUNK);
  first.solana.fail = [];
  first.solana.sent = [];
  const said: string[] = [];
  const second = new Pages({ file: r.file, connection: connectionTo(first.solana), recorder: first.recorder, now: () => r.clock.t, say: (m) => said.push(m), pause: async () => {} });
  assert.strictEqual(await second.catchUp(), 1);
  const whole = found(cutPage(r.file, { index: 0, offset: 0 }, r.clock.t));
  assert.ok(first.solana.pages[0]?.text.equals(whole.text));
  assert.deepStrictEqual(first.solana.sent, [...Array(Math.ceil(whole.text.length / CHUNK) - 3).fill("write_text"), "close_page"]);
});

test("an open page that no longer matches the file is dropped and cut again", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  const wrong = found(pageOfRange(r.file, { index: 0, offset: 0 }, 0, 1));
  solana.apply({ name: "open_page", header: { ...wrong.header, index: 0, prevRecordHead: ZERO, textLen: wrong.header.textLen + 5 } });
  assert.strictEqual(await p.catchUp(), 2);
  assert.deepStrictEqual(solana.sent.slice(0, 2), ["abandon_page", "open_page"]);
  assert.deepStrictEqual([solana.pages[0]?.header.firstEntry, solana.pages[0]?.header.lastEntry], [0, 3]);
});

test("an open page that does match the file is finished as it is", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  const short = found(pageOfRange(r.file, { index: 0, offset: 0 }, 0, 1));
  solana.apply({ name: "open_page", header: { ...short.header, index: 0, prevRecordHead: ZERO } });
  assert.strictEqual(await p.catchUp(), 3);
  assert.ok(!solana.sent.includes("abandon_page"));
  assert.deepStrictEqual(solana.pages.map((pg) => [pg.header.firstEntry, pg.header.lastEntry]), [[0, 1], [2, 3], [4, 6]]);
});

test("a file that isn't the one Solana has the start of is refused", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(1), 1);
  const other = threeHours();
  fs.appendFileSync(other.file, "");
  const lines = fs.readFileSync(other.file, "utf8").split("\n");
  lines[4] = found(lines[4]).replace(/"prev":"[0-9a-f]{64}"/, `"prev":"${"ab".repeat(32)}"`);
  fs.writeFileSync(other.file, lines.join("\n"));
  const q = new Pages({ file: other.file, connection: connectionTo(solana), recorder: p.recorder, now: () => other.clock.t, say: () => {} });
  await assert.rejects(q.catchUp(), /doesn't follow what Solana has/);
  assert.strictEqual(solana.state.pageCount, 1);
  const stranger = new Pages({ file: r.file, connection: connectionTo(solana), recorder: Keypair.generate(), now: () => r.clock.t, say: () => {} });
  await assert.rejects(stranger.catchUp(), /the record's recorder is/);
});

test("a file shorter than what Solana has is said, not passed over", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(), 2);
  const fresh = record();
  fresh.add.start();
  const q = new Pages({ file: fresh.file, connection: connectionTo(solana), recorder: p.recorder, now: () => r.clock.t, say: () => {}, pause: async () => {} });
  await assert.rejects(q.catchUp(), /holds fewer than the 7 entries Solana already has/);
  const none = new Pages({ file: path.join(path.dirname(fresh.file), "missing.jsonl"), connection: connectionTo(solana), recorder: p.recorder, now: () => r.clock.t, say: () => {} });
  assert.strictEqual(await none.catchUp(), 0);
});
function forged(file: string, from: string, to: string) {
  const copy = tmp("forged.jsonl");
  const text = fs.readFileSync(file, "utf8");
  assert.ok(text.includes(from));
  fs.writeFileSync(copy, text.split(from).join(to));
  return copy;
}

test("read back from the transactions alone, the pages are the file's and end on the account's fingerprint", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  r.clock.t = T0 + 3 * HOUR_MS + GRACE_MS;
  assert.strictEqual(await p.catchUp(), 3);
  const back = checkSteps(solana.steps, stateOf(solana), r.file);
  assert.deepStrictEqual(back.problems, []);
  assert.strictEqual(back.whole, true);
  assert.strictEqual(back.unchecked, false);
  assert.deepStrictEqual(back.pages.map((pg) => pg.header.index), [0, 1, 2]);
  assert.strictEqual(hex(found(back.pages[2]?.head)), hex(solana.state.head));
  assert.deepStrictEqual(checkSteps(solana.steps, stateOf(solana)).problems, []);
  const bad = checkSteps(solana.steps, stateOf(solana), forged(r.file, "Look at the stars!", "Look at the moon!"));
  assert.ok(bad.problems.some((m) => m.startsWith("page 0:")), bad.problems.join("; "));
  const cut = solana.steps.filter((_s, i) => i !== 2);
  assert.ok(checkSteps(cut, stateOf(solana)).problems.length > 0);
});

test("a node that has lost the record's first transactions: its pages are checked, and the file checks the account", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  r.clock.t = T0 + 3 * HOUR_MS + GRACE_MS;
  assert.strictEqual(await p.catchUp(), 3);
  const recent = solana.steps.slice(3);
  assert.strictEqual(recent[0]?.instruction.name, "close_page");
  const back = checkSteps(recent, stateOf(solana), r.file);
  assert.deepStrictEqual(back.problems, []);
  assert.strictEqual(back.whole, false);
  assert.strictEqual(back.unchecked, false);
  assert.deepStrictEqual(back.pages.map((pg) => pg.header.index), [1, 2]);
  const bare = checkSteps(recent, stateOf(solana));
  assert.deepStrictEqual(bare.problems, []);
  assert.strictEqual(bare.unchecked, true);
  const early = checkSteps(recent, stateOf(solana), forged(r.file, "Look at the stars!", "Look at the moon!"));
  assert.ok(early.problems.some((m) => m.includes("fingerprint of the pages")), early.problems.join("; "));
  assert.ok(!early.problems.some((m) => m.startsWith("page 2:")));
  const late = checkSteps(recent, stateOf(solana), forged(r.file, "They all laughed.", "They all cried."));
  assert.ok(late.problems.some((m) => m.startsWith("page 2:")), late.problems.join("; "));
  assert.deepStrictEqual(checkSteps([], stateOf(solana), r.file).problems, []);
  assert.strictEqual(checkSteps([], stateOf(solana)).unchecked, true);
  assert.ok(checkSteps([], stateOf(solana), forged(r.file, "Woof!", "Meow!")).problems.length > 0);
});

test("the account is checked against the file as far as its pages go, and no further", async () => {
  const r = threeHours();
  const { p, solana } = poster(r.file, r.clock);
  assert.strictEqual(await p.catchUp(), 2);
  assert.deepStrictEqual(accountAgainstFile(stateOf(solana), r.file), []);
  r.clock.t = T0 + 2 * HOUR_MS + 60_000;
  r.add.line("lily", "And then they went home.");
  assert.deepStrictEqual(accountAgainstFile(stateOf(solana), r.file), []);
  const short = tmp("short.jsonl");
  fs.writeFileSync(short, fs.readFileSync(r.file, "utf8").split("\n").slice(0, 5).join("\n") + "\n");
  assert.match(accountAgainstFile(stateOf(solana), short).join("; "), /the file holds 5 entries|don't end where/);
  assert.strictEqual(hex(found(headBefore(r.file, 0))), hex(ZERO));
  assert.strictEqual(hex(found(headBefore(r.file, 7))), hex(solana.state.recordHead));
  assert.strictEqual(headBefore(r.file, 99), null);
});

test("on its timer it posts what is due, says what is wrong once, and carries on", async () => {
  const r = threeHours();
  const said: string[] = [];
  const { p, solana } = poster(r.file, r.clock, { say: (m) => said.push(m) });
  const until = async (ok: () => unknown) => {
    for (let i = 0; i < 400 && !ok(); i++) await new Promise((res) => setTimeout(res, 5));
    assert.ok(ok(), "it didn't happen in two seconds");
  };
  solana.fail = Array(40).fill("dropped");
  p.start(5, 2);
  await until(() => p.info().problem);
  assert.match(p.info().problem ?? "", /dropped/);
  await until(() => solana.fail.length === 0);
  await until(() => p.info().posted === 2);
  p.stop();
  assert.strictEqual(p.info().problem, null);
  assert.strictEqual(said.filter((m) => /dropped/.test(m)).length, 1);
  assert.deepStrictEqual(p.info().last?.entries, [4, 6]);
  assert.strictEqual(p.info().record, recordPda(1).toBase58());
  assert.strictEqual(solana.state.pageCount, 2);
});

test("a key can be a file or the key itself, and an address is logged without its key", () => {
  const kp = Keypair.generate();
  const file = tmp("key.json");
  fs.writeFileSync(file, JSON.stringify([...kp.secretKey]));
  assert.ok(loadKey(file, "--key").publicKey.equals(kp.publicKey));
  assert.ok(loadKey(JSON.stringify([...kp.secretKey]), "--key").publicKey.equals(kp.publicKey));
  assert.strictEqual(hostOf("https://devnet.helius-rpc.com/?api-key=SECRET"), "devnet.helius-rpc.com");
  assert.ok(recordPda(1) instanceof PublicKey && !recordPda(1).equals(recordPda(2)));
});
