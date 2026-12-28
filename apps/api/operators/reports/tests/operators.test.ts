import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Operators } from "../operators.ts";
import type { Limits, LoggedReport, SignedReport } from "../operators.ts";
import { OperatorError } from "../refusals.ts";
import type { OperatorErrorCode } from "../refusals.ts";
import { parseReport, HEADING } from "../report.ts";
import { AppendLog, eachEntry, checkLog } from "../../../append-log/index.ts";
import { verifySignature } from "../../../signatures/index.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
type Clock = { t: number };
type Said = { from?: number; [field: string]: unknown };
type Body = { at: number; [field: string]: unknown };

const sign = (kp: Keypair, message: string) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const code = (c: OperatorErrorCode) => (e: unknown): e is OperatorError => e instanceof OperatorError && e.code === c;
const hashOf = (slot: number) => Keypair.fromSeed(Buffer.alloc(32, slot % 251)).publicKey.toBase58();
const rootOf = (slot: number) => (slot % 251).toString(16).padStart(2, "0").repeat(32);

function setup(limits: Partial<Limits> = {}) {
  const clock = { t: Date.parse("2026-12-11T12:00:00.000Z") };
  const chain = { tip: 5000, held: 3000 };
  const operators = new Operators({
    chain: CHAIN,
    tip: async () => chain.tip,
    block: async (slot) => (slot >= chain.held ? { blockhash: hashOf(slot), stateRoot: rootOf(slot) } : null),
    limits,
    now: () => clock.t,
  });
  return { operators, clock, chain };
}

function report(kp: Keypair, clock: Clock, slot: number, extra: Said = {}) {
  const from = extra.from === undefined ? 4000 : extra.from;
  const body = { v: 1, genesis: CHAIN, key: kp.publicKey.toBase58(), slot, blockhash: hashOf(slot), stateRoot: rootOf(slot), since: 1797000000, from, checked: slot - from, software: "neuron-node 0.1.0", at: Math.floor(clock.t / 1000), ...extra };
  const message = `${HEADING}\n${JSON.stringify(body)}`;
  return { message, signature: sign(kp, message) };
}

async function send(operators: Operators, signed: SignedReport, client = "1.1.1.1") {
  const entry = await operators.take(signed, client);
  operators.taken(entry);
  return entry;
}

async function listed(operators: Operators, clock: Clock, kp: Keypair, client = "1.1.1.1") {
  for (let i = 0; i < 3; i++) {
    if (i) clock.t += 10 * 60_000;
    await send(operators, report(kp, clock, 4980 + i), client);
  }
}

test("a report signed by neuron-node reads here as the same report", () => {
  const message = 'Neuron Network: an operator\'s report\n{"v":1,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":1797000000,"from":1000,"checked":200,"solana":1050,"software":"neuron-node 0.1.0","at":1797000600}'; // gitleaks:allow (an operator's public key, not a secret)
  const signature = "3vC4pHkNnjjdbZe3qMpxeoarG24kkTOwD+XSl8asdLAc40MBoyjEpEECHPBETLlrVmvCWdi72Cf7I/ilPqa9DA==";
  const r = parseReport(message);
  assert.ok(r);
  assert.deepStrictEqual([r.key, r.slot, r.from, r.checked, r.solana], ["GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB", 1200, 1000, 200, 1050]);
  assert.ok(verifySignature(message, signature, r.key));
  assert.ok(!verifySignature(message.replace('"slot":1200', '"slot":1201'), signature, r.key));
});

test("a report from a chain with the model lane says what was done with the answers", async () => {
  const message = 'Neuron Network: an operator\'s report\n{"v":2,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":1797000000,"from":1000,"checked":200,"answers":{"checked":true,"from":1100},"software":"neuron-node 0.1.0","at":1797000600}'; // gitleaks:allow (an operator's public key, not a secret)
  const signature = "DQrOjJEk8KInSvtyeCfkevpySwjbExP/8bk9TdMIp5VZ+smXQo9ma/yaFs8HVBA/TBRdNpn4lW2WJjZsMkhLBw==";
  const r = parseReport(message);
  assert.ok(r);
  assert.deepStrictEqual([r.v, r.answers], [2, { checked: true, from: 1100 }]);
  assert.ok(verifySignature(message, signature, r.key));

  const body = JSON.parse(message.slice(HEADING.length + 1));
  const as = (changes: object) => parseReport(`${HEADING}\n${JSON.stringify({ ...body, ...changes })}`);
  assert.ok(as({ answers: { checked: false } }));
  for (const bad of [
    { answers: undefined },
    { v: 1 },
    { answers: { checked: true } },
    { answers: { checked: true, from: 999 } },
    { answers: { checked: false, from: 1100 } },
    { answers: { checked: "yes", from: 1100 } },
    { answers: { checked: true, from: 1100, extra: 1 } },
    { answers: [true] },
    { v: 3 },
  ]) {
    assert.strictEqual(as(bad), null, JSON.stringify(bad));
  }

  const { operators, clock } = setup();
  const kp = Keypair.generate();
  await listed(operators, clock, kp);
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 4990, { v: 2, answers: { checked: true, from: 4500 } }));
  assert.deepStrictEqual(operators.list().list[0]?.answers, { checked: true, from: 4500 });
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 5000, { v: 2, answers: { checked: false } }));
  assert.deepStrictEqual(operators.list().list[0]?.answers, { checked: false, from: null });
  const other = Keypair.generate();
  await listed(operators, clock, other, "2.2.2.2");
  assert.strictEqual(operators.list().list.find((f) => f.key === other.publicKey.toBase58())?.answers, null);
});

test("a version 3 report says how many answers were seen and how many were run again", async () => {
  const message = 'Neuron Network: an operator\'s report\n{"v":3,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":1797000000,"from":1000,"checked":200,"answers":{"mode":"picked","from":1100,"seen":81200,"run":4060},"software":"neuron-node 0.1.0","at":1797000600}'; // gitleaks:allow (an operator's public key, not a secret)
  const signature = "Aj8JKqLr3m+/xyCeAmjbQ19JFC3gkbv/hWTy8w04Na0hMkK8StitkmlyLpRNvrzGC1vJYecvAiWTAnqZlOzABQ==";
  const r = parseReport(message);
  assert.ok(r);
  assert.deepStrictEqual([r.v, r.answers], [3, { mode: "picked", from: 1100, seen: 81200, run: 4060 }]);
  assert.ok(verifySignature(message, signature, r.key));

  const body = JSON.parse(message.slice(HEADING.length + 1));
  const as = (answers: object) => parseReport(`${HEADING}\n${JSON.stringify({ ...body, answers })}`);
  assert.ok(as({ mode: "all", from: 1100, seen: 7, run: 7 }));
  assert.ok(as({ mode: "none", seen: 7, run: 0 }));
  for (const bad of [
    { mode: "picked", from: 1100, seen: 5, run: 6 },
    { mode: "all", from: 1100, seen: 7, run: 3 },
    { mode: "none", seen: 7, run: 1 },
    { mode: "none", from: 1100, seen: 7, run: 0 },
    { mode: "picked", seen: 7, run: 1 },
    { mode: "picked", from: 999, seen: 7, run: 1 },
    { mode: "some", from: 1100, seen: 7, run: 1 },
    { mode: "picked", from: 1100, seen: 7.5, run: 1 },
    { checked: true, from: 1100 },
    { mode: "picked", from: 1100, seen: 7, run: 1, extra: 1 },
  ]) {
    assert.strictEqual(as(bad), null, JSON.stringify(bad));
  }

  const { operators, clock } = setup();
  const kp = Keypair.generate();
  await listed(operators, clock, kp);
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 4990, { v: 3, answers: { mode: "picked", from: 4500, seen: 400, run: 20 } }));
  assert.deepStrictEqual(operators.list().list[0]?.answers, { mode: "picked", from: 4500, seen: 400, run: 20, taken: 0, recorded: [] });
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 5000, { v: 3, answers: { mode: "none", seen: 400, run: 0 } }));
  assert.deepStrictEqual(operators.list().list[0]?.answers, { mode: "none", from: null, seen: 400, run: 0, taken: 0, recorded: [] });
});

test("a version 4 report counts the answers of models taken as recorded apart, and names the models", async () => {
  const small = Keypair.generate().publicKey.toBase58();
  const large = Keypair.generate().publicKey.toBase58();
  const as = (v: number, answers: object) => parseReport(report(Keypair.generate(), { t: 1797000600_000 }, 1200, { v, from: 1000, answers }).message);
  assert.ok(as(3, { mode: "all", from: 1100, seen: 7, run: 7 }), "the version 3 report these are built on reads");

  const r = as(4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: [large] });
  assert.ok(r);
  assert.deepStrictEqual([r.v, r.answers], [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: [large] }]);
  assert.ok(as(4, { mode: "picked", from: 1100, seen: 7, run: 1, taken: 9, recorded: [small, large] }));
  assert.ok(as(4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5 }));
  for (const [v, bad] of [
    [4, { mode: "all", from: 1100, seen: 7, run: 3, taken: 5, recorded: [large] }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, recorded: [large] }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: -1, recorded: [large] }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: [] }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: [large, large] }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: ["not an address"] }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: large }],
    [4, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded: Array.from({ length: 17 }, (_, i) => `${large.slice(0, -2)}${"ABCDEFGHJKLMNPQRS"[i]}a`) }],
    [4, { mode: "none", seen: 7, run: 0, taken: 5, recorded: [large] }],
    [3, { mode: "all", from: 1100, seen: 7, run: 7, taken: 5 }],
    [3, { mode: "all", from: 1100, seen: 7, run: 7, recorded: [large] }],
  ] satisfies [v: number, bad: object][]) {
    assert.strictEqual(as(v, bad), null, JSON.stringify([v, bad]));
  }

  const { operators, clock } = setup();
  const kp = Keypair.generate();
  await listed(operators, clock, kp);
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 4990, { v: 4, answers: { mode: "all", from: 4500, seen: 150, run: 150, taken: 250, recorded: [large] } }));
  assert.deepStrictEqual(operators.list().list[0]?.answers, { mode: "all", from: 4500, seen: 150, run: 150, taken: 250, recorded: [large] });
});

test("a report is taken, compared with our block and listed", async () => {
  const { operators, clock } = setup();
  const kp = Keypair.generate();
  const entry = await send(operators, report(kp, clock, 4980, { solana: 4950 }));
  assert.strictEqual(entry.type, "report");
  assert.strictEqual(entry.key, kp.publicKey.toBase58());
  assert.strictEqual(entry.agrees, true);
  assert.deepStrictEqual(operators.info(), { operators: 0, active: 0, reports: 0 });
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 4985));
  assert.strictEqual(operators.list().count, 0);
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 4990, { solana: 4950 }));
  assert.deepStrictEqual(operators.info(), { operators: 1, active: 1, reports: 3 });
  const { count, list } = operators.list();
  assert.strictEqual(count, 1);
  const [shown] = list;
  assert.ok(shown);
  assert.deepStrictEqual(
    { key: shown.key, active: shown.active, slot: shown.slot, from: shown.from, checked: shown.checked, agrees: shown.agrees, solana: shown.solana, reports: shown.reports },
    { key: kp.publicKey.toBase58(), active: true, slot: 4990, from: 4000, checked: 990, agrees: true, solana: 4950, reports: 3 }
  );

  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 5000));
  assert.strictEqual(operators.list().list[0]?.reports, 4);
  clock.t += 31 * 60_000;
  assert.deepStrictEqual(operators.info(), { operators: 1, active: 0, reports: 4 });
  assert.strictEqual(operators.list().list[0]?.active, false);
});

test("a new key is listed only after its reports have matched our blocks for a while", async () => {
  const { operators, clock } = setup();
  const keyOf = (kp: Keypair) => kp.publicKey.toBase58();
  const row = (kp: Keypair) => operators.list().list.find((f) => f.key === keyOf(kp));

  const loud = Keypair.generate();
  await send(operators, report(loud, clock, 4990, { disagrees: { slot: 4991, details: ["anything at all"] } }), "1.0.0.1");
  const wrong = Keypair.generate();
  await send(operators, report(wrong, clock, 4990, { stateRoot: "11".repeat(32) }), "1.0.0.2");
  const old = Keypair.generate();
  await send(operators, report(old, clock, 2500, { from: 2000 }), "1.0.0.3");
  const quick = Keypair.generate();
  for (let i = 0; i < 3; i++) {
    if (i) clock.t += 4 * 60_000;
    await send(operators, report(quick, clock, 4980 + i), "1.0.0.4");
  }
  assert.strictEqual(operators.list().count, 0);
  clock.t += 8 * 60_000;
  await send(operators, report(quick, clock, 4990), "1.0.0.4");
  assert.ok(row(quick));

  const mixed = Keypair.generate();
  await send(operators, report(mixed, clock, 4980), "1.0.0.5");
  clock.t += 10 * 60_000;
  await send(operators, report(mixed, clock, 4985, { blockhash: hashOf(1) }), "1.0.0.5");
  clock.t += 10 * 60_000;
  await send(operators, report(mixed, clock, 4990), "1.0.0.5");
  assert.strictEqual(row(mixed), undefined);
  clock.t += 10 * 60_000;
  await send(operators, report(mixed, clock, 4995), "1.0.0.5");
  assert.ok(row(mixed));
  clock.t += 10 * 60_000;
  await send(operators, report(mixed, clock, 4999, { disagrees: { slot: 5000, details: ["state_root: recorded aa, replayed bb"] } }), "1.0.0.5");
  assert.deepStrictEqual([row(mixed)?.agrees, row(mixed)?.disagrees], [true, 5000]);
  assert.deepStrictEqual(operators.info(), { operators: 2, active: 1, reports: 9 });
});

test("reports from all keys together are capped by the hour", async () => {
  const { operators, clock } = setup({ perHour: 4 });
  const a = Keypair.generate();
  await listed(operators, clock, a);
  clock.t += 10 * 60_000;
  await send(operators, report(Keypair.generate(), clock, 4990), "2.0.0.1");
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "2.0.0.2"), (e) => code("hour")(e) && e.status === 429 && (e.retryIn ?? 0) > 0);
  await send(operators, report(a, clock, 4995, { disagrees: { slot: 4996, details: ["blockhash: recorded x, replayed y"] } }));
  clock.t += 41 * 60_000;
  await send(operators, report(Keypair.generate(), clock, 4990), "2.0.0.3");
});

test("a block that isn't ours is kept as a report that differs, and one we no longer hold as unknown", async () => {
  const { operators, clock } = setup();
  const a = Keypair.generate();
  await listed(operators, clock, a);
  clock.t += 10 * 60_000;
  const differs = await send(operators, report(a, clock, 4990, { stateRoot: "11".repeat(32) }));
  assert.strictEqual(differs.agrees, false);
  assert.deepStrictEqual([operators.list().list[0]?.agrees, operators.list().list[0]?.disagreed], [false, 1]);

  const b = Keypair.generate();
  const old = await send(operators, report(b, clock, 2500, { from: 2000 }), "2.2.2.2");
  assert.strictEqual(old.agrees, null);

  const c = Keypair.generate();
  await listed(operators, clock, c, "3.3.3.3");
  clock.t += 10 * 60_000;
  await send(operators, report(c, clock, 4990), "3.3.3.3");
  clock.t += 30_000;
  await assert.rejects(send(operators, report(c, clock, 4995), "3.3.3.3"), code("soon"));
  const found = await send(operators, report(c, clock, 4995, { disagrees: { slot: 4996, details: ["state_root: recorded aa, replayed bb"] } }), "3.3.3.3");
  assert.strictEqual(found.agrees, true);
  const row = operators.list().list.find((f) => f.key === c.publicKey.toBase58());
  assert.deepStrictEqual([row?.disagrees, row?.disagreed], [4996, 1]);
  clock.t += 30_000;
  await assert.rejects(send(operators, report(c, clock, 4995, { disagrees: { slot: 4996, details: [] } }), "3.3.3.3"), code("soon"));
});

test("what isn't a report, or isn't this chain's or this key's, is turned down", async () => {
  const { operators, clock } = setup();
  const kp = Keypair.generate();
  const good = report(kp, clock, 4990);
  const body = JSON.parse(good.message.slice(HEADING.length + 1));
  const remade = (change: (body: Body) => void) => {
    const b = { ...body };
    change(b);
    const message = `${HEADING}\n${JSON.stringify(b)}`;
    return { message, signature: sign(kp, message) };
  };

  for (const bad of [
    { message: JSON.stringify(body), signature: good.signature },
    { message: `${HEADING}\nnot json`, signature: good.signature },
    { message: `${HEADING} \n${JSON.stringify(body)}`, signature: good.signature },
    { message: 7, signature: good.signature },
    remade((b) => { b.v = 2; }),
    remade((b) => { b.checked = 5; }),
    remade((b) => { b.from = 4991; b.checked = 0; }),
    remade((b) => { b.slot = -1; }),
    remade((b) => { b.slot = 1.5; }),
    remade((b) => { b.stateRoot = "zz".repeat(32); }),
    remade((b) => { b.key = "not a key"; }),
    remade((b) => { b.solana = 6000; }),
    remade((b) => { b.disagrees = { slot: 1, details: "x" }; }),
    remade((b) => { b.software = "x".repeat(65); }),
    remade((b) => { b.note = "y".repeat(5000); }),
  ]) {
    await assert.rejects(operators.take(bad), code("report"), JSON.stringify(bad).slice(0, 120));
  }

  await assert.rejects(operators.take(remade((b) => { b.genesis = "FufvACgv838yuZbvuF3NtLRG4Wp8WZbSfQVL5XkJSnba"; })), code("chain"));
  await assert.rejects(operators.take(remade((b) => { b.at -= 11 * 60; })), code("stale"));
  await assert.rejects(operators.take(remade((b) => { b.at += 3 * 60; })), code("stale"));
  await assert.rejects(operators.take(remade((b) => { b.slot = 5006; b.checked = 1006; })), code("ahead"));
  const other = Keypair.generate();
  await assert.rejects(operators.take({ message: good.message, signature: sign(other, good.message) }), code("signature"));
  await assert.rejects(operators.take({ message: good.message, signature: "AAAA" }), code("signature"));

  await send(operators, good);
  await assert.rejects(operators.take(good), code("again"));
  assert.strictEqual(operators.byKey.get(kp.publicKey.toBase58())?.reports, 1);
});

test("one place can't fill the list with new keys, and the list has an end", async () => {
  const { operators, clock } = setup({ newKeysPerDay: 3, maxKeys: 5 });
  for (let i = 0; i < 3; i++) await send(operators, report(Keypair.generate(), clock, 4990), "9.9.9.9");
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "9.9.9.9"), code("rate"));
  await send(operators, report(Keypair.generate(), clock, 4990), "8.8.8.8");
  await send(operators, report(Keypair.generate(), clock, 4990), "7.7.7.7");
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "6.6.6.6"), code("full"));
  clock.t += 24 * 3600_000 + 1;
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "9.9.9.9"), code("full"));
  assert.strictEqual(operators.byKey.size, 5);
});

test("the log is enough to bring the list back, and each line checks by itself", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "operators-"));
  const file = path.join(dir, "operators.jsonl");
  const { operators, clock } = setup();
  const log = new AppendLog(file, () => clock.t);
  const keys: [Keypair, Keypair] = [Keypair.generate(), Keypair.generate()];
  const logged = async (kp: Keypair, slot: number, client: string) => {
    const entry = await operators.take(report(kp, clock, slot), client);
    assert.ok(log.add(entry));
    operators.taken(entry);
  };
  for (const [i, kp] of keys.entries()) await logged(kp, 4980 + i, `1.1.1.${i}`);
  for (const slot of [4990, 5000]) {
    clock.t += 10 * 60_000;
    await logged(keys[0], slot, "1.1.1.0");
  }
  assert.deepStrictEqual(operators.list().list.map((f) => f.key), [keys[0].publicKey.toBase58()]);

  assert.strictEqual(checkLog(file).entries, 4);
  const again = setup().operators;
  Object.assign(again, { now: () => clock.t });
  eachEntry(file, (e) => again.addLogged(e));
  assert.deepStrictEqual(again.list().list, operators.list().list);
  await assert.rejects(again.take(report(keys[0], { t: clock.t }, 5000)), code("again"));
  eachEntry<LoggedReport>(file, (e) => assert.ok(verifySignature(e.message, e.signature, parseReport(e.message)?.key)));

  again.reset("FufvACgv838yuZbvuF3NtLRG4Wp8WZbSfQVL5XkJSnba");
  assert.deepStrictEqual(again.info(), { operators: 0, active: 0, reports: 0 });
  assert.strictEqual(again.list().list.length, 0);
  fs.rmSync(dir, { recursive: true });
});

test("a key reporting and not listed yet is joining, with how many reports matched, until it is listed", async () => {
  const { operators, clock } = setup();
  const kp = Keypair.generate();
  await send(operators, report(kp, clock, 4980));
  assert.deepStrictEqual(operators.pending().map((p) => [p.key, p.job, p.matched, p.needs]), [[kp.publicKey.toBase58(), "checks", 1, 3]]);
  assert.strictEqual(operators.list().list.length, 0);
  for (let i = 1; i < 3; i++) {
    clock.t += 10 * 60_000;
    await send(operators, report(kp, clock, 4980 + i));
  }
  assert.deepStrictEqual(operators.pending(), []);
  assert.strictEqual(operators.list().list.length, 1);
});

test("a joining key that has gone quiet is no longer shown", async () => {
  const { operators, clock } = setup();
  await send(operators, report(Keypair.generate(), clock, 4980));
  clock.t += 31 * 60_000;
  assert.deepStrictEqual(operators.pending(), []);
});

async function listedMany(operators: Operators, clock: Clock, n: number): Promise<Keypair[]> {
  const keys: Keypair[] = [];
  for (let i = 0; i < n; i++) {
    const kp = Keypair.generate();
    await listed(operators, clock, kp, `10.0.0.${i + 1}`);
    keys.push(kp);
  }
  return keys;
}
const rowOf = (operators: Operators, kp: Keypair) => operators.list().list.find((f) => f.key === kp.publicKey.toBase58());

test("one operator that says a block differs while others got ours there is the odd one out for that block", async () => {
  const { operators, clock } = setup();
  const [a, b, c] = await listedMany(operators, clock, 3);
  assert.ok(a && b && c);
  clock.t += 10 * 60_000;
  await send(operators, report(a, clock, 4990, { disagrees: { slot: 4981, details: ["state_root: recorded aa, replayed bb"] } }), "10.0.0.1");
  const row = rowOf(operators, a);
  assert.deepStrictEqual(row?.verdict, { slot: 4981, kind: "odd", agree: 2 });
  assert.deepStrictEqual(row?.odd, { at: [4981], after: 3 });
  assert.strictEqual(rowOf(operators, b)?.verdict, null);
  assert.deepStrictEqual(rowOf(operators, c)?.odd.at, []);
});

test("a block only one operator reported stays not confirmed, until another runs it and gets ours", async () => {
  const { operators, clock } = setup();
  const [a, b] = await listedMany(operators, clock, 2);
  assert.ok(a && b);
  clock.t += 10 * 60_000;
  await send(operators, report(a, clock, 4994, { disagrees: { slot: 4995, details: [] } }), "10.0.0.1");
  assert.deepStrictEqual(rowOf(operators, a)?.verdict, { slot: 4995, kind: "alone" });
  assert.deepStrictEqual(rowOf(operators, a)?.odd.at, []);
  await send(operators, report(b, clock, 5000), "10.0.0.2");
  assert.deepStrictEqual(rowOf(operators, a)?.verdict, { slot: 4995, kind: "odd", agree: 1 });

  const alone = setup();
  const [solo] = await listedMany(alone.operators, alone.clock, 1);
  assert.ok(solo);
  alone.clock.t += 10 * 60_000;
  await send(alone.operators, report(solo, alone.clock, 4990, { stateRoot: "11".repeat(32) }), "10.0.0.1");
  assert.deepStrictEqual(rowOf(alone.operators, solo)?.verdict, { slot: 4990, kind: "alone" });
});

test("when several operators say the same block differs, none of them is marked: it is a disagreement", async () => {
  const { operators, clock } = setup();
  const [a, b, c] = await listedMany(operators, clock, 3);
  assert.ok(a && b && c);
  clock.t += 10 * 60_000;
  const differs = { disagrees: { slot: 4981, details: [] } };
  await send(operators, report(a, clock, 4990, differs), "10.0.0.1");
  await send(operators, report(b, clock, 4990, differs), "10.0.0.2");
  for (const kp of [a, b]) {
    assert.deepStrictEqual(rowOf(operators, kp)?.verdict, { slot: 4981, kind: "shared" });
    assert.deepStrictEqual(rowOf(operators, kp)?.odd.at, []);
  }
  assert.strictEqual(rowOf(operators, c)?.verdict, null);
  assert.strictEqual(operators.list().count, 3);
});

test("an operator that is the odd one out for the set number of blocks is taken off the list", async () => {
  const { operators, clock } = setup({ oddAfter: 2 });
  const [a, b] = await listedMany(operators, clock, 2);
  assert.ok(a && b);
  clock.t += 10 * 60_000;
  await send(operators, report(a, clock, 4990, { disagrees: { slot: 4981, details: [] } }), "10.0.0.1");
  assert.deepStrictEqual(rowOf(operators, a)?.odd, { at: [4981], after: 2 });
  assert.strictEqual(operators.list().count, 2);
  clock.t += 10 * 60_000;
  await send(operators, report(a, clock, 4982, { stateRoot: "11".repeat(32) }), "10.0.0.1");
  assert.strictEqual(rowOf(operators, a), undefined);
  assert.deepStrictEqual(operators.list().list.map((f) => f.key), [b.publicKey.toBase58()]);
  assert.strictEqual(operators.info().operators, 1);
  assert.ok(!operators.pending().some((p) => p.key === a.publicKey.toBase58()));
});
