import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { AppendLog } from "../../append-log/index.ts";
import { openProfiles } from "../../profile/index.ts";
import { check } from "../profiles-backup.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const MIA = { name: "Mia", trait: "shy", type: "cat", love: "the moon" };
const entriesOf = (file: string) => fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

function site(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-12T12:00:00.000Z") });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "profiles-copy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const kept = path.join(dir, "profiles.jsonl");
  const profiles = openProfiles({ file: kept, asked: () => {}, picked: () => {}, cast: [{ id: "lily", name: "Lily" }], loves: ["the moon"], chain: CHAIN, chainNo: () => 2, chapterAt: () => "2026-12-12T11:58:00.000Z", turnMs: () => 0, saved: null, site: "https://site.test", fonts: dir, emit: () => {}, log: () => {} });
  const { guests } = profiles;
  const save = (key: Keypair, wanted: object) => {
    const { sign: message } = profiles.prepare({ wallet: key.publicKey.toBase58(), character: MIA, visit: true, ...wanted }, "one place");
    profiles.submit({ message, signature: Buffer.from(ed25519.sign(Buffer.from(message), key.secretKey.slice(0, 32))).toString("base64") }, "one place");
  };
  const visit = (n: number) => {
    const turn = guests.turn(1);
    assert.ok(turn);
    const { guest } = turn;
    for (const [i, who] of [null, guest.name, "Lily"].entries()) {
      guests.turn(1);
      guests.wrote({ n: n + i, who, line: `Line ${n + i}.` });
    }
  };
  return { dir, kept, guests, save, visit };
}

test("a copy of the log checks out, or says what's wrong with it", (t) => {
  const { dir, kept, save, visit } = site(t);
  const [a, b] = [Keypair.generate(), Keypair.generate()];
  const address = (kp: Keypair) => kp.publicKey.toBase58();
  save(a, { name: "Zed" });
  save(b, { character: { ...MIA, name: "Tom" } });
  visit(10);
  visit(13);
  t.mock.timers.tick(11 * 60_000);
  save(a, { name: "Zed", character: { ...MIA, name: "Kit", type: "dragon" }, visit: false });
  const log = entriesOf(kept);
  const story = new AppendLog(path.join(dir, "story.jsonl"));
  story.add({ type: "start", chain: 2, next: 10 });
  for (const e of log) if (e.type === "visit") for (const l of e.lines) story.add({ chain: 2, type: "line", n: l.n, line: l.line });
  const c = check(kept, story.file);
  assert.deepEqual(c.problems, []);
  assert.deepEqual([c.signed, c.wallets, c.named, c.visits, c.lines, c.inStory], [3, 2, 1, 2, 6, 6]);
  assert.deepEqual([c.bytes, c.head], [new AppendLog(kept).bytes, new AppendLog(kept).head]);
  assert.equal(check(kept).inStory, null);
  const short = path.join(dir, "short.jsonl");
  fs.writeFileSync(short, fs.readFileSync(story.file, "utf8").split("\n").slice(0, 3).join("\n") + "\n");
  assert.deepEqual([check(kept, short).problems, check(kept, short).inStory], [[], 2]);

  const raw = fs.readFileSync(kept, "utf8").split("\n").filter(Boolean);
  const entryAt = (at: number) => JSON.parse(raw[at] ?? "");
  const last = entryAt(4);
  assert.deepEqual([last.type, last.character.name, last.visit], ["profile", "Kit", false]);
  const copy = path.join(dir, "copy.jsonl");
  const problems = (entry: object) => {
    fs.writeFileSync(copy, `${raw.slice(0, 4).join("\n")}\n${JSON.stringify(entry)}\n`);
    return check(copy, story.file).problems;
  };
  assert.deepEqual(problems(last), []);
  const says = ["entry 5: the message doesn't say what the entry says"];
  assert.deepEqual(problems({ ...last, character: { ...last.character, type: "cat" } }), says);
  assert.deepEqual(problems({ ...last, name: "Zod" }), says);
  assert.deepEqual(problems({ ...last, visit: true }), says);
  assert.deepEqual(problems({ ...last, wallet: address(b) }), says);
  assert.deepEqual(problems({ ...last, signature: entryAt(0).signature }), [`entry 5: the signature isn't ${address(a)}'s`]);
  assert.deepEqual(problems({ ...last, id: entryAt(0).id }), ["entry 5: its id isn't its signature's"]);
  const visited = entryAt(2);
  assert.equal(visited.type, "visit");
  fs.writeFileSync(copy, `${raw.slice(0, 2).join("\n")}\n${JSON.stringify({ ...visited, name: "Rex" })}\n`);
  assert.deepEqual(check(copy).problems, [`entry 3: a visit of Rex, a character ${visited.wallet} hadn't signed`]);
  fs.writeFileSync(copy, `${JSON.stringify({ ...entryAt(0), at: "2020-01-01T00:00:00.000Z" })}\n${raw.slice(1).join("\n")}\n`);
  assert.deepEqual(check(copy, story.file).problems, ["entry 2 doesn't follow the entry before it"]);
  const other = new AppendLog(path.join(dir, "other.jsonl"));
  for (const e of log) if (e.type === "visit") for (const l of e.lines) other.add({ chain: 2, type: "line", n: l.n, line: l.n === 14 ? "Something else." : l.line });
  assert.deepEqual(check(kept, other.file).problems, ["turn 14 of a character's isn't that line in the story"]);
});

test("a copy of the log checks the lines a character said while it stayed in the story", (t) => {
  const { dir, kept, guests, save, visit } = site(t);
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  save(kp, { character: { ...MIA, name: "Tom" } });
  visit(10);
  guests.noteLine(wallet, { n: 20, who: "Tom", line: "Hello again!" });
  guests.noteLine(wallet, { n: 21, who: "Lily", line: "Hi, Tom." });
  const log = entriesOf(kept);
  const story = new AppendLog(path.join(dir, "story.jsonl"));
  for (const e of log) for (const l of e.type === "visit" ? e.lines : e.type === "said" ? [e] : []) story.add({ chain: 2, type: "line", n: l.n, line: l.line });
  const c = check(kept, story.file);
  assert.deepEqual([c.problems, c.visits, c.lines, c.inStory], [[], 1, 4, 4]);
  const raw = fs.readFileSync(kept, "utf8").split("\n").filter(Boolean);
  const copy = path.join(dir, "copy.jsonl");
  fs.writeFileSync(copy, `${raw.slice(0, 2).join("\n")}\n${JSON.stringify({ ...JSON.parse(raw[2] ?? ""), name: "Rex" })}\n`);
  assert.deepEqual(check(copy).problems, [`entry 3: a line of Rex, a character ${wallet} hadn't signed`]);
});
