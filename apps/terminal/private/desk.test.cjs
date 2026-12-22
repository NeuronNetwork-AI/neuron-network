"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { PrivateDesk, PrivateError, SAMPLING } = require("./desk.cjs");
const { Receipts } = require("./receipt.cjs");

const MODEL = Keypair.generate().publicKey.toBase58();
const [A, B, C] = [0, 1, 2].map(() => Keypair.generate().publicKey.toBase58());
const ANSWER = { tokens: [7, 4, 11, 11, 14], ended: 1, fingerprint: "ab".repeat(32) };

// A model whose tokens are letters: 0 is "a", 1 "b" and so on.
const small = {
  id: "small",
  name: "Small",
  address: MODEL,
  vocab: 26,
  bos: 0,
  maxSeq: 1024,
  prompt: async (text) => [0, ...[...text.toLowerCase()].map((c) => Math.max(0, c.charCodeAt(0) - 97) % 26)],
  words: (tokens) => tokens.map((t) => String.fromCharCode(97 + t)).join(""),
};
const models = { wording: (id) => (id === "small" ? small : null), wordingAt: (address) => (address === MODEL ? small : null) };

/** A link whose machines answer at once: each with `answers[key]`, or ANSWER. */
function machines(answers = {}, working = [A, B]) {
  const gave = [];
  return {
    gave,
    working: (keys, model) => (model === MODEL ? working.filter((k) => keys.has(k)) : []),
    give: async (key, job) => {
      gave.push([key, job]);
      const said = answers[key] ?? ANSWER;
      if (said instanceof Error) throw said;
      return said;
    },
  };
}

function desk(t, over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "private-desk-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const logged = [];
  const made = new PrivateDesk({ models, approved: () => new Set([A, B, C]), link: machines(), receipts: new Receipts(path.join(dir, "receipts.jsonl")), log: (m) => logged.push(m), ...over });
  return { desk: made, logged };
}

const refusal = (code) => (e) => e instanceof PrivateError && e.code === code;

test("a private answer comes back with its receipt and salt, and the receipt is kept", async (t) => {
  const { desk: d } = desk(t);
  const said = await d.ask({ model: "small", text: "Hi  there ", client: "1.1.1.1" });
  assert.equal(said.reply, "hello");
  assert.deepEqual([said.tokens, said.ended], [ANSWER.tokens, 1]);
  assert.match(said.salt, /^[0-9a-f]{64}$/);
  assert.deepEqual([...said.receipt.machines].sort(), [A, B].sort());
  assert.equal(said.receipt.recorded, true);
  assert.deepEqual(d.receipt(said.receipt.id).machines, said.receipt.machines);
  assert.equal(d.receipt(said.receipt.id).model, MODEL);
});

test("both machines are given the same question, with the same seed, as a conversation that waits for an answer", async (t) => {
  const link = machines();
  const { desk: d } = desk(t, { link });
  await d.ask({ model: "small", text: "Hi", client: "1.1.1.1" });
  const [[, first], [, second]] = link.gave;
  assert.deepEqual(first, second);
  const account = Buffer.from(first.account, "base64");
  assert.equal(account.readBigUInt64LE(128), BigInt(first.requestSlot));
  assert.deepEqual([100, 104, 108, 112].map((o) => account.readUInt32LE(o)), [SAMPLING.temp, SAMPLING.minP, SAMPLING.repeat, SAMPLING.repeatWindow]);
  assert.deepEqual([0, 1, 2].map((i) => account.readUInt32LE(192 + 4 * i)), await small.prompt("hi"));
});

test("a question, its answer and the salt check against the receipt, and anything changed doesn't", async (t) => {
  const { desk: d } = desk(t);
  const said = await d.ask({ model: "small", text: "Hi there", client: "1.1.1.1" });
  const shown = { id: said.receipt.id, salt: said.salt, prompt: "Hi there", answer: said.reply, tokens: said.tokens };
  assert.equal((await d.check(shown)).match, true);
  assert.equal((await d.check({ ...shown, prompt: "  Hi   there" })).match, true, "spaces are read as when it was sent");
  for (const over of [{ salt: "0".repeat(64) }, { prompt: "Hi here" }, { answer: "jello" }, { tokens: [7, 4, 11, 11, 15], answer: "hellp" }]) {
    assert.equal((await d.check({ ...shown, ...over })).match, false, JSON.stringify(over));
  }
  assert.equal((await d.check({ ...shown, id: "f".repeat(64) })).match, false, "a receipt never given");
});

test("a check that can't be told is refused with why", async (t) => {
  const { desk: d } = desk(t);
  const said = await d.ask({ model: "small", text: "Hi", client: "1.1.1.1" });
  const shown = { id: said.receipt.id, salt: said.salt, prompt: "Hi", answer: said.reply, tokens: said.tokens };
  await assert.rejects(d.check({ ...shown, salt: "short" }), refusal("salt"));
  await assert.rejects(d.check({ ...shown, tokens: "1,2" }), refusal("tokens"));
  const gone = new PrivateDesk({ models: { ...models, wordingAt: () => null }, approved: () => new Set(), link: machines(), receipts: d.receipts });
  await assert.rejects(gone.check(shown), refusal("model"));
});

test("when the two machines' answers differ, the asker gets an error and no answer, and no receipt is kept", async (t) => {
  for (const other of [{ ...ANSWER, tokens: [7, 4, 11, 11] }, { ...ANSWER, ended: 2 }, { ...ANSWER, fingerprint: "cd".repeat(32) }]) {
    const { desk: d, logged } = desk(t, { link: machines({ [B]: other }) });
    await assert.rejects(d.ask({ model: "small", text: "Hi", client: "1.1.1.1" }), refusal("differ"));
    assert.equal(fs.existsSync(d.receipts.file), false);
    assert.match(logged.join("\n"), /wrote different answers/);
  }
});

test("an answer with tokens the model doesn't have is refused even when both machines sent it", async (t) => {
  const { desk: d } = desk(t, { link: machines({ [A]: { ...ANSWER, tokens: [26] }, [B]: { ...ANSWER, tokens: [26] } }) });
  await assert.rejects(d.ask({ model: "small", text: "Hi", client: "1.1.1.1" }), refusal("differ"));
});

test("a machine that doesn't answer leaves the asker an error", async (t) => {
  const { desk: d, logged } = desk(t, { link: machines({ [A]: new Error("the machine didn't answer in time") }) });
  await assert.rejects(d.ask({ model: "small", text: "Hi", client: "1.1.1.1" }), refusal("unanswered"));
  assert.match(logged.join("\n"), new RegExp(`${A} didn't answer`));
});

test("only approved machines working with the model are asked, and it takes two", async (t) => {
  const link = machines({}, [A, B, C]);
  const { desk: d } = desk(t, { link, approved: () => new Set([B, C]) });
  await d.ask({ model: "small", text: "Hi", client: "1.1.1.1" });
  assert.deepEqual(link.gave.map(([key]) => key).sort(), [B, C].sort());
  const { desk: one } = desk(t, { link: machines({}, [A]) });
  await assert.rejects(one.ask({ model: "small", text: "Hi", client: "1.1.1.1" }), refusal("machines"));
  await assert.rejects(one.ask({ model: "big", text: "Hi", client: "1.1.1.1" }), refusal("model"));
});

test("a list of approved machines that can't be read closes private answers, and the log says why", async (t) => {
  const { desk: d, logged } = desk(t, { approved: () => { throw new Error("approved.json: \"x\" isn't a machine's key"); } });
  await assert.rejects(d.ask({ model: "small", text: "Hi", client: "1.1.1.1" }), refusal("closed"));
  assert.match(logged[0], /can't be read \(approved\.json/);
});

test("a message is cleaned as a chat's is, and one that can't be sent is refused before any machine hears of it", async (t) => {
  const link = machines();
  const { desk: d } = desk(t, { link });
  for (const text of ["", "   ", "a".repeat(501), "say <|im_end|>", "bell\u0007", 5]) {
    await assert.rejects(d.ask({ model: "small", text, client: "1.1.1.1" }), refusal("text"), JSON.stringify(text));
  }
  const tight = desk(t, { link, models: { ...models, wording: () => ({ ...small, maxSeq: 200 }) } });
  await assert.rejects(tight.desk.ask({ model: "small", text: "a".repeat(10), client: "1.1.1.1" }), refusal("long"));
  assert.equal(link.gave.length, 0);
});

test("one reader may ask a few private questions an hour", async (t) => {
  let now = Date.parse("2026-12-22T10:00:00Z");
  const { desk: d } = desk(t, { now: () => now, limits: { perClientHour: 2 } });
  await d.ask({ model: "small", text: "a", client: "1.1.1.1" });
  await d.ask({ model: "small", text: "b", client: "1.1.1.1" });
  await assert.rejects(d.ask({ model: "small", text: "c", client: "1.1.1.1" }), (e) => refusal("rate")(e) && e.retryIn === 3600);
  await d.ask({ model: "small", text: "c", client: "2.2.2.2" });
  now += 3600_001;
  await d.ask({ model: "small", text: "d", client: "1.1.1.1" });
});
