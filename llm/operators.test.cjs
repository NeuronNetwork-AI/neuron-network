// node --test llm/operators.test.cjs
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Operators, OperatorError, parseReport, HEADING } = require("./operators.cjs");
const { Transcript, each, check } = require("./transcript.cjs");

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const sign = (kp, message) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const code = (c) => (e) => e instanceof OperatorError && e.code === c;
const hashOf = (slot) => Keypair.fromSeed(Buffer.alloc(32, slot % 251)).publicKey.toBase58();
const rootOf = (slot) => (slot % 251).toString(16).padStart(2, "0").repeat(32);

/** A chain at slot 5,000 that still holds its blocks from 3,000, and a clock the test moves. */
function setup(limits = {}) {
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

/** What an operator at `slot` sends, signed. */
function report(kp, clock, slot, extra = {}) {
  const from = extra.from === undefined ? 4000 : extra.from;
  const body = { v: 1, genesis: CHAIN, key: kp.publicKey.toBase58(), slot, blockhash: hashOf(slot), stateRoot: rootOf(slot), since: 1797000000, from, checked: slot - from, software: "neuron-node 0.1.0", at: Math.floor(clock.t / 1000), ...extra };
  const message = `${HEADING}\n${JSON.stringify(body)}`;
  return { message, signature: sign(kp, message) };
}

async function send(operators, signed, client = "1.1.1.1") {
  const entry = await operators.take(signed, client);
  operators.taken(entry);
  return entry;
}

test("a report signed by neuron-node reads here as the same report", () => {
  // The pair rollup/node/src/follow.rs checks in its own test.
  const message = 'Neuron Network: an operator\'s report\n{"v":1,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":1797000000,"from":1000,"checked":200,"solana":1050,"software":"neuron-node 0.1.0","at":1797000600}'; // gitleaks:allow (an operator's public key, not a secret)
  const signature = "3vC4pHkNnjjdbZe3qMpxeoarG24kkTOwD+XSl8asdLAc40MBoyjEpEECHPBETLlrVmvCWdi72Cf7I/ilPqa9DA==";
  const r = parseReport(message);
  assert.deepStrictEqual([r.key, r.slot, r.from, r.checked, r.solana], ["GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB", 1200, 1000, 200, 1050]);
  const { verifySignature } = require("./asks.cjs");
  assert.ok(verifySignature(message, signature, r.key));
  assert.ok(!verifySignature(message.replace('"slot":1200', '"slot":1201'), signature, r.key));
});

test("a report from a chain with the model lane says what was done with the answers", async () => {
  // The pair rollup/node/src/follow.rs signs in its own test: version 2, answers run again
  // from slot 1,100.
  const message = 'Neuron Network: an operator\'s report\n{"v":2,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":1797000000,"from":1000,"checked":200,"answers":{"checked":true,"from":1100},"software":"neuron-node 0.1.0","at":1797000600}'; // gitleaks:allow (an operator's public key, not a secret)
  const signature = "DQrOjJEk8KInSvtyeCfkevpySwjbExP/8bk9TdMIp5VZ+smXQo9ma/yaFs8HVBA/TBRdNpn4lW2WJjZsMkhLBw==";
  const r = parseReport(message);
  assert.deepStrictEqual([r.v, r.answers], [2, { checked: true, from: 1100 }]);
  const { verifySignature } = require("./asks.cjs");
  assert.ok(verifySignature(message, signature, r.key));

  // What a report can't say of the answers.
  const body = JSON.parse(message.slice(HEADING.length + 1));
  const as = (changes) => parseReport(`${HEADING}\n${JSON.stringify({ ...body, ...changes })}`);
  assert.ok(as({ answers: { checked: false } }));
  for (const bad of [
    { answers: undefined }, // version 2 without them
    { v: 1 }, // version 1 with them
    { answers: { checked: true } }, // run again from where?
    { answers: { checked: true, from: 999 } }, // before the operator started
    { answers: { checked: false, from: 1100 } },
    { answers: { checked: "yes", from: 1100 } },
    { answers: { checked: true, from: 1100, extra: 1 } },
    { answers: [true] },
    { v: 3 },
  ]) {
    assert.strictEqual(as(bad), null, JSON.stringify(bad));
  }

  // Taken and listed, with what it said.
  const { operators, clock } = setup();
  const kp = Keypair.generate();
  await send(operators, report(kp, clock, 4990, { v: 2, answers: { checked: true, from: 4500 } }));
  assert.deepStrictEqual(operators.list().list[0].answers, { checked: true, from: 4500 });
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 5000, { v: 2, answers: { checked: false } }));
  assert.deepStrictEqual(operators.list().list[0].answers, { checked: false, from: null });
  const other = Keypair.generate();
  await send(operators, report(other, clock, 5000));
  assert.strictEqual(operators.list().list.find((f) => f.key === other.publicKey.toBase58()).answers, null);
});

test("a report is taken, compared with our block and listed", async () => {
  const { operators, clock } = setup();
  const kp = Keypair.generate();
  const entry = await send(operators, report(kp, clock, 4990, { solana: 4950 }));
  assert.strictEqual(entry.type, "report");
  assert.strictEqual(entry.key, kp.publicKey.toBase58());
  assert.strictEqual(entry.agrees, true);
  assert.deepStrictEqual(operators.info(), { operators: 1, active: 1, reports: 1 });
  const { count, list } = operators.list();
  assert.strictEqual(count, 1);
  assert.deepStrictEqual(
    { key: list[0].key, active: list[0].active, slot: list[0].slot, from: list[0].from, checked: list[0].checked, agrees: list[0].agrees, solana: list[0].solana, reports: list[0].reports },
    { key: kp.publicKey.toBase58(), active: true, slot: 4990, from: 4000, checked: 990, agrees: true, solana: 4950, reports: 1 }
  );

  // Ten minutes on it reports again; half an hour after its last report it isn't running.
  clock.t += 10 * 60_000;
  await send(operators, report(kp, clock, 5000));
  assert.strictEqual(operators.list().list[0].reports, 2);
  clock.t += 31 * 60_000;
  assert.deepStrictEqual(operators.info(), { operators: 1, active: 0, reports: 2 });
  assert.strictEqual(operators.list().list[0].active, false);
});

test("a block that isn't ours is kept as a report that differs, and one we no longer hold as unknown", async () => {
  const { operators, clock } = setup();
  const a = Keypair.generate();
  const differs = await send(operators, report(a, clock, 4990, { stateRoot: "11".repeat(32) }));
  assert.strictEqual(differs.agrees, false);
  assert.strictEqual(operators.list().list[0].disagreed, 1);

  const b = Keypair.generate();
  const old = await send(operators, report(b, clock, 2500, { from: 2000 }), "2.2.2.2");
  assert.strictEqual(old.agrees, null);

  // An operator that found a block that differs says which, and may say so at once.
  const c = Keypair.generate();
  await send(operators, report(c, clock, 4990), "3.3.3.3");
  clock.t += 30_000;
  await assert.rejects(send(operators, report(c, clock, 4995), "3.3.3.3"), code("soon"));
  const found = await send(operators, report(c, clock, 4995, { disagrees: { slot: 4996, details: ["state_root: recorded aa, replayed bb"] } }), "3.3.3.3");
  assert.strictEqual(found.agrees, true);
  const row = operators.list().list.find((f) => f.key === c.publicKey.toBase58());
  assert.deepStrictEqual([row.disagrees, row.disagreed], [4996, 1]);
  // Saying it again right away is refused like any other report.
  clock.t += 30_000;
  await assert.rejects(send(operators, report(c, clock, 4995, { disagrees: { slot: 4996, details: [] } }), "3.3.3.3"), code("soon"));
});

test("what isn't a report, or isn't this chain's or this key's, is turned down", async () => {
  const { operators, clock } = setup();
  const kp = Keypair.generate();
  const good = report(kp, clock, 4990);
  const body = JSON.parse(good.message.slice(HEADING.length + 1));
  const remade = (change) => {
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
  // Signed by another key than the one it names.
  const other = Keypair.generate();
  await assert.rejects(operators.take({ message: good.message, signature: sign(other, good.message) }), code("signature"));
  await assert.rejects(operators.take({ message: good.message, signature: "AAAA" }), code("signature"));

  // The same report twice.
  await send(operators, good);
  await assert.rejects(operators.take(good), code("again"));
  assert.strictEqual(operators.info().reports, 1);
});

test("one place can't fill the list with new keys, and the list has an end", async () => {
  const { operators, clock } = setup({ newKeysPerDay: 3, maxKeys: 5 });
  for (let i = 0; i < 3; i++) await send(operators, report(Keypair.generate(), clock, 4990), "9.9.9.9");
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "9.9.9.9"), code("rate"));
  // From elsewhere there is room, until the list is full.
  await send(operators, report(Keypair.generate(), clock, 4990), "8.8.8.8");
  await send(operators, report(Keypair.generate(), clock, 4990), "7.7.7.7");
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "6.6.6.6"), code("full"));
  // A day later the first place may bring more, were there room.
  clock.t += 24 * 3600_000 + 1;
  await assert.rejects(send(operators, report(Keypair.generate(), clock, 4990), "9.9.9.9"), code("full"));
  assert.strictEqual(operators.info().operators, 5);
});

test("the log is enough to bring the list back, and each line checks by itself", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "operators-"));
  const file = path.join(dir, "operators.jsonl");
  const { operators, clock } = setup();
  const log = new Transcript(file, () => clock.t);
  const keys = [Keypair.generate(), Keypair.generate()];
  for (const [i, kp] of keys.entries()) {
    const entry = await operators.take(report(kp, clock, 4980 + i), `1.1.1.${i}`);
    assert.ok(log.add(entry));
    operators.taken(entry);
  }
  clock.t += 10 * 60_000;
  const entry = await operators.take(report(keys[0], clock, 5000), "1.1.1.0");
  assert.ok(log.add(entry));
  operators.taken(entry);

  // Every entry names the one before it.
  assert.strictEqual(check(file).entries, 3);
  // A terminal that starts with this log has the same list, and won't take a logged report again.
  const again = setup().operators;
  again.now = () => clock.t;
  each(file, (e) => again.addLogged(e));
  assert.deepStrictEqual(again.list().list, operators.list().list);
  await assert.rejects(again.take(report(keys[0], { t: clock.t }, 5000)), code("again"));
  // A line by itself: the message, the signature and the key in the message.
  const { verifySignature } = require("./asks.cjs");
  each(file, (e) => assert.ok(verifySignature(e.message, e.signature, parseReport(e.message).key)));

  // On a new chain the old chain's operators are off the list; their reports stay in the log.
  again.reset("FufvACgv838yuZbvuF3NtLRG4Wp8WZbSfQVL5XkJSnba");
  assert.deepStrictEqual(again.info(), { operators: 0, active: 0, reports: 3 });
  assert.strictEqual(again.list().list.length, 0);
  fs.rmSync(dir, { recursive: true });
});
