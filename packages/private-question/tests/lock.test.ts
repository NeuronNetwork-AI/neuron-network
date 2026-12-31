import test from "node:test";
import assert from "node:assert";
import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { fromBase64, joinBytes, randomBytes, textBytes, toBase64 } from "../bytes.ts";
import { sealBytes } from "../cipher.ts";
import { inRandomOrder } from "../group.ts";
import { lockQuestion, openQuestion } from "../index.ts";
import type { LockedQuestion } from "../index.ts";
import { bodyKeyOf, fingerprintOf } from "../locked-question.ts";
import { padQuestion } from "../padding.ts";
import { writeQuestion } from "../question.ts";
import { SUITE, suite, wrapKey } from "../suite.ts";
import type { Machine } from "./a-question.ts";
import { aQuestion, ask, makeMachines, openAs, refusedAs } from "./a-question.ts";

const POST_QUANTUM_KEY_BYTES = 1184;
const POST_QUANTUM_EXCHANGE_BYTES = 1088;

const saying = (text: string) => aQuestion({ conversation: { kind: "text", turns: [{ from: "user", text }] } });
const bodyBytes = ({ body }: LockedQuestion) => fromBase64(body).length;

function flipped(text: string, at: number): string {
  const bytes = fromBase64(text);
  bytes[at] = found(bytes[at]) ^ 1;
  return toBase64(bytes);
}

test("every machine of the group opens the question and reads all of it", async () => {
  const { machines, locked } = await ask();
  for (const at of machines.keys()) assert.deepStrictEqual((await openAs(machines, at, locked)).question, aQuestion());
});

test("a conversation sent as tokens arrives as the same tokens", async () => {
  const question = aQuestion({ conversation: { kind: "tokens", tokens: [1, 0, 31999] } });
  const { machines, locked } = await ask(question);
  assert.deepStrictEqual((await openAs(machines, 0, locked)).question, question);
});

test("a machine the question isn't locked for can't open it, nor under another's name", async () => {
  const { locked } = await ask();
  const [stranger] = await makeMachines(1);
  const { keys } = found(stranger);
  await assert.rejects(openQuestion(locked, "stranger", keys), refusedAs("not-for-this-machine"));
  await assert.rejects(openQuestion(locked, "machine-0", keys), refusedAs("damaged"));
});

test("the lock is the hybrid of X25519 and ML-KEM-768", async () => {
  const { locked } = await ask();
  assert.deepStrictEqual([suite.KEM.id, suite.KDF.id, suite.AEAD.id], [0x647a, 0x0001, 0x0002]);
  assert.strictEqual(locked.suite, "MLKEM768-X25519/HKDF-SHA256/AES-256-GCM");
  assert.strictEqual(fromBase64(found(locked.openings[0]).exchange).length, 1120);
});

test("holding only one half of the key opens nothing, whichever half it is", async () => {
  const machines = await makeMachines(8);
  const [first, second] = [found(machines[0]), found(machines[1])];
  const mixed = joinBytes(first.key.slice(0, POST_QUANTUM_KEY_BYTES), second.key.slice(POST_QUANTUM_KEY_BYTES));
  const { locked } = await lockQuestion(aQuestion(), [{ id: "machine-0", key: mixed }, ...machines.slice(1)]);
  await assert.rejects(openQuestion(locked, "machine-0", first.keys), refusedAs("damaged"));
  await assert.rejects(openQuestion(locked, "machine-0", second.keys), refusedAs("damaged"));
});

test("a change to any part of the locked question is refused", async () => {
  const { machines, locked } = await ask();
  const own = found(locked.openings.find(({ machine }) => machine === "machine-0"));
  const withOwn = (changes: Partial<typeof own>) => ({ ...locked, openings: [{ ...own, ...changes }] });
  const changed = [
    withOwn({ exchange: flipped(own.exchange, 0) }),
    withOwn({ exchange: flipped(own.exchange, POST_QUANTUM_EXCHANGE_BYTES) }),
    withOwn({ exchange: "AAAA" }),
    withOwn({ wrappedKey: flipped(own.wrappedKey, 0) }),
    { ...locked, fingerprint: flipped(locked.fingerprint, 0) },
    { ...locked, body: flipped(locked.body, 100) },
    { ...locked, body: "" },
    { ...locked, openings: "none" },
    null,
  ];
  for (const received of changed) await assert.rejects(openAs(machines, 0, received), refusedAs("damaged"));
  await assert.rejects(openAs(machines, 0, { ...locked, suite: "X25519" }), refusedAs("unknown-suite"));
});

test("one machine's opening doesn't work on another question", async () => {
  const machines = await makeMachines(8);
  const { locked: one } = await lockQuestion(aQuestion(), machines);
  const { locked: other } = await lockQuestion(saying("Something else"), machines);
  await assert.rejects(openAs(machines, 0, { ...other, openings: one.openings }), refusedAs("damaged"));
});

async function lockedByHand({ id, key }: Machine, padded: Bytes, statedFor = fingerprintOf): Promise<LockedQuestion> {
  const questionKey = randomBytes(32);
  const body = await sealBytes(await bodyKeyOf(questionKey), 0, padded);
  const fingerprint = await statedFor(questionKey, body);
  const { exchange, wrappedKey } = found(await wrapKey({ questionKey, fingerprint }, key));
  const openings = [{ machine: id, exchange: toBase64(exchange), wrappedKey: toBase64(wrappedKey) }];
  return { suite: SUITE, openings, fingerprint: toBase64(fingerprint), body: toBase64(body) };
}

test("a lock whose fingerprint isn't its key's is refused, so all machines of a group read one question", async () => {
  const machines = await makeMachines(1);
  const padded = padQuestion(writeQuestion(aQuestion()));
  const honest = await lockedByHand(found(machines[0]), padded);
  assert.deepStrictEqual((await openAs(machines, 0, honest)).question, aQuestion());
  const dishonest = await lockedByHand(found(machines[0]), padded, async () => randomBytes(32));
  await assert.rejects(openAs(machines, 0, dishonest), refusedAs("damaged"));
});

test("a machine refuses locked bytes that no device of ours would write", async () => {
  const machines = await makeMachines(1);
  const content = writeQuestion(aQuestion());
  const beyondTheEnd = padQuestion(content);
  new DataView(beyondTheEnd.buffer).setUint32(0, beyondTheEnd.length - 3);
  const invalidLetter = writeQuestion(saying("?"));
  invalidLetter[invalidLetter.indexOf(63)] = 0xff;
  const halfAnEmoji = new TextDecoder().decode(writeQuestion(saying("?"))).replace("?", "\\ud83d");
  const strange = [padQuestion(content).slice(0, 5000), beyondTheEnd, padQuestion(invalidLetter), padQuestion(textBytes("[]")), padQuestion(textBytes(halfAnEmoji))];
  for (const [at, padded] of strange.entries()) {
    await assert.rejects(openAs(machines, 0, await lockedByHand(found(machines[0]), padded)), refusedAs("damaged"), String(at));
  }
});

test("a question with settings that make no sense is refused by the machine", async () => {
  const wrong = [{ model: "stories" }, { longestAnswer: 0 }, { seed: 2n ** 64n }, { seed: -1n }, { salt: new Uint8Array(31) }, { requestId: new Uint8Array(0) }];
  for (const changes of wrong) {
    const { machines, locked } = await ask(aQuestion(changes));
    await assert.rejects(openAs(machines, 0, locked), refusedAs("damaged"), JSON.stringify(Object.keys(changes)));
  }
});

test("questions of different lengths look the same up to 16 KB, then go up in steps", async () => {
  const machines = await makeMachines(8);
  const sizeOf = async (letters: number) => bodyBytes((await lockQuestion(saying("a".repeat(letters)), machines)).locked);
  const sizes = [await sizeOf(1), await sizeOf(15_000), await sizeOf(17_000), await sizeOf(100_000), await sizeOf(1_000_000)];
  assert.deepStrictEqual(sizes, [16_400, 16_400, 65_552, 262_160, 1_048_592]);
  await assert.rejects(sizeOf(1_048_576), refusedAs("question-too-long"));
  const fullest = 16_384 - 4 - writeQuestion(saying("")).length;
  assert.deepStrictEqual([await sizeOf(fullest), await sizeOf(fullest + 1)], [16_400, 65_552]);
});

test("the same question locked twice shares nothing that can be seen", async () => {
  const machines = await makeMachines(8);
  const [one, other] = [(await lockQuestion(aQuestion(), machines)).locked, (await lockQuestion(aQuestion(), machines)).locked];
  assert.notStrictEqual(one.body, other.body);
  assert.notStrictEqual(one.fingerprint, other.fingerprint);
  const secrets = (locked: LockedQuestion) => locked.openings.flatMap(({ exchange, wrappedKey }) => [exchange, wrappedKey]);
  assert.strictEqual(new Set([...secrets(one), ...secrets(other)]).size, 32);
});

test("a question is locked for 20 machines picked at random when more hold the model", async () => {
  const machines = await makeMachines(25);
  const { locked, answerKeys } = await lockQuestion(aQuestion(), machines);
  const names = locked.openings.map(({ machine }) => machine);
  assert.strictEqual(new Set(names).size, 20);
  assert.deepStrictEqual([...answerKeys.keys()], names);
  const seen = new Set(Array.from({ length: 1000 }, () => inRandomOrder(machines)).flatMap((group) => found(group[0]).id));
  assert.strictEqual(seen.size, 25);
});

test("fewer than 8 machines, or one listed twice, and nothing is locked", async () => {
  const machines = await makeMachines(8);
  await assert.rejects(lockQuestion(aQuestion(), machines.slice(1)), refusedAs("too-few-machines"));
  await assert.rejects(lockQuestion(aQuestion(), [...machines, found(machines[0])]), refusedAs("machine-listed-twice"));
});
