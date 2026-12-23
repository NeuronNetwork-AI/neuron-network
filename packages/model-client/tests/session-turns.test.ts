import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemInstruction, Transaction } from "@solana/web3.js";
import type { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { found } from "../../../tests/shared/found.ts";
import * as pq from "../pq.ts";
import { Llm } from "../chain.ts";
import { ChatModel, StorySession } from "../session.ts";
import type { ModelFile } from "../session.ts";

type Setup = { info?: object; keys?: Map<string, pq.PqKey>; statusOf?: (signature: string) => object };
type Turn = { prompt?: number[]; sampling?: object; cosigners?: Keypair[] };
type Sent = Pick<Transaction, "instructions" | "signatures"> & { wire: Buffer };
type CreateTurn = Parameters<typeof StorySession.create>[2];
type Accounts = { story: StorySession; model: ChatModel; payer: Keypair };

const LIMIT = { timeout: 10_000 };
const MODEL = { max_seq: 256, part_layers: 2, head_len: 1_000, kv_parts: [2_000, 2_000, 3_000], parts: [1], vocab: [] };
const TURN = { prompt: [1, 300], maxNew: 40, sampling: { temp: 0.5, minP: 0.25, seed: 7, repeat: 1.5, repeatWindow: 32 } };
const LANDED = { confirmationStatus: "confirmed", err: null };
const START = "09";
const APPEND = "08";
const REWIND = "0a";
const CLOSE = "06";

async function chainOf({ info = {}, keys = new Map(), statusOf = () => LANDED }: Setup = {}) {
  const [payer, program, address] = [Keypair.generate(), Keypair.generate().publicKey, Keypair.generate().publicKey];
  const sent: Sent[] = [];
  const connection = {
    getMinimumBalanceForRentExemption: async (space: number) => space * 10,
    getLatestBlockhash: async () => ({ blockhash: Keypair.generate().publicKey.toBase58() }),
    getSignatureStatuses: async (signatures: string[]) => ({ value: signatures.map((signature) => statusOf(signature)) }),
    sendRawTransaction: async (wire: Buffer) => {
      sent.push({ wire, ...Transaction.from(wire) });
      return `signature ${sent.length}`;
    },
  };
  const llm = new Llm(connection as unknown as Connection, payer, program, {}, { pollMs: 5, pq: keys, maxTxBytes: 64 * 1024 });
  const model = await ChatModel.at({ ...MODEL, ...info } as unknown as ModelFile, program, address);
  return { payer, program, sent, llm, model, create: (turn: Turn = {}) => StorySession.create(llm, model, { ...TURN, ...turn } as CreateTurn) };
}

async function startedOn(setup: Setup = {}) {
  const chain = await chainOf(setup);
  const story = await chain.create();
  chain.sent.length = 0;
  return { ...chain, story };
}

async function speakerWithKey() {
  await pq.load();
  const speaker = Keypair.generate();
  return { speaker, keys: new Map([[speaker.publicKey.toBase58(), pq.PqKey.generate()]]) };
}

const firstOf = (sent: Sent | undefined) => found(found(sent).instructions[0]);
const instructionOf = (sent: Sent | undefined) => firstOf(sent).data.toString("hex");
const signersOf = (sent: Sent | undefined) => found(sent).signatures.map(({ publicKey }) => publicKey.toBase58()).sort();
const addressesOf = (...signers: (Keypair | PublicKey)[]) => signers.map((signer) => ("publicKey" in signer ? signer.publicKey : signer).toBase58()).sort();
const quantumSignersOf = (sent: Sent | undefined) => pq.attestationsOf(found(sent).wire).attestations.map(({ signer }) => signer.toBase58());

function accountsOf(sent: Sent | undefined, { story, model, payer }: Accounts) {
  const names = new Map<string, string>(([[story.session, "session"], [model.address, "model"], [payer.publicKey, "payer"], ...story.kv.map((key: PublicKey, j: number): [PublicKey, string] => [key, `cache ${j}`])] as [PublicKey, string][]).map(([key, name]) => [key.toBase58(), name]));
  return firstOf(sent).keys.map(({ pubkey, isWritable }) => `${names.get(pubkey.toBase58())}${isWritable ? ", written" : ""}`);
}

const madeWithSeed = (instruction: TransactionInstruction) => {
  const { basePubkey, seed, space, lamports, programId, newAccountPubkey } = SystemInstruction.decodeCreateWithSeed(instruction);
  return { base: basePubkey.toBase58(), seed, space, lamports, owner: programId.toBase58(), address: newAccountPubkey.toBase58() };
};

test("a new session's account has room for its owner and its state, and belongs to the model's program", LIMIT, async () => {
  const { create, sent, program } = await chainOf();

  const story = await create();

  const { newAccountPubkey, space, lamports, programId } = SystemInstruction.decodeCreateAccount(firstOf(sent[0]));
  assert.deepEqual([space, lamports], [1_032, 10_320]);
  assert.deepEqual([newAccountPubkey.toBase58(), programId.toBase58()], [story.session.toBase58(), program.toBase58()]);
});

test("a new session's cache parts are made two to a transaction, at the addresses the program looks for", LIMIT, async () => {
  const { create, sent, program } = await chainOf();

  const story = await create();

  const base = story.session.toBase58();
  const owner = program.toBase58();
  const [first, second, third] = story.kv.map((key: PublicKey) => key.toBase58());
  assert.deepEqual(sent.slice(1, -1).map(({ instructions }) => instructions.map(madeWithSeed)), [
    [
      { base, seed: "kv0", space: 2_048, lamports: 20_480, owner, address: first },
      { base, seed: "kv1", space: 2_048, lamports: 20_480, owner, address: second },
    ],
    [{ base, seed: "kv2", space: 3_048, lamports: 30_480, owner, address: third }],
  ]);
});

test("a new session starts last, with its prompt, its word limit and how to pick words", LIMIT, async () => {
  const { create, sent, payer, model } = await chainOf();

  const story = await create();

  const start = sent.at(-1);
  assert.equal(instructionOf(start), [START, "0001", "0200", "2800", "00800000", "00400000", "0700000000000000", "00800100", "2000", "0100", "2c01"].join(""));
  assert.deepEqual(accountsOf(start, { story, model, payer }), ["session, written", "model", "payer, written", "cache 0, written", "cache 1, written", "cache 2, written"]);
  assert.equal(story.lastTx, "signature 4");
});

test("a new session's own key signs its first start, so nobody else can start it first", LIMIT, async () => {
  const { create, sent, payer } = await chainOf();

  const story = await create();

  assert.deepEqual(signersOf(sent.at(-1)), addressesOf(payer, story.session));
});

test("a session with nothing said about picking words gets the usual settings", LIMIT, async () => {
  const { create, sent } = await chainOf();

  await create({ sampling: {} });

  assert.equal(instructionOf(sent.at(-1)), [START, "0001", "0200", "2800", "00000100", "9a190000", "0100000000000000", "00000000", "4000", "0100", "2c01"].join(""));
});

test("a temperature and a least chance of zero are kept, not taken for the usual settings", LIMIT, async () => {
  const { create, sent } = await chainOf();

  await create({ sampling: { temp: 0, minP: 0, seed: 0, repeat: 1 } });

  assert.equal(instructionOf(sent.at(-1)), [START, "0001", "0200", "2800", "00000000", "00000000", "0000000000000000", "00000000", "4000", "0100", "2c01"].join(""));
});

test("a session whose cache can't be made is never started", LIMIT, async () => {
  const { create, sent } = await chainOf({ statusOf: (signature) => (signature === "signature 2" ? { err: "InsufficientFunds" } : LANDED) });

  await assert.rejects(create(), { message: 'create cache parts: signature 2 failed: "InsufficientFunds"' });
  assert.equal(sent.length, 2);
});

test("a restart sends the new prompt to the same accounts, signed by the owner alone", LIMIT, async () => {
  const { story, sent, payer, model } = await startedOn();

  const signature = await story.restart({ ...TURN, prompt: [5] });

  assert.equal(sent.length, 1);
  assert.match(instructionOf(sent[0]), /^09.*20000500$/);
  assert.deepEqual(accountsOf(sent[0], { story, model, payer }), ["session, written", "model", "payer, written", "cache 0, written", "cache 1, written", "cache 2, written"]);
  assert.deepEqual(signersOf(sent[0]), addressesOf(payer));
  assert.deepEqual([signature, story.lastTx], ["signature 1", "signature 1"]);
});

test("a turn is added with its word limit and its words, and leaves the cache alone", LIMIT, async () => {
  const { story, sent, payer, model } = await startedOn();
  (story as { lastTx?: string | null }).lastTx = null;

  const signature = await story.append([2, 65_535], 300);

  assert.equal(instructionOf(sent[0]), [APPEND, "2c01", "0200", "ffff"].join(""));
  assert.deepEqual(accountsOf(sent[0], { story, model, payer }), ["session, written", "model", "payer, written"]);
  assert.deepEqual([signature, story.lastTx], ["signature 1", "signature 1"]);
});

test("a model with more than 65,536 words is sent its prompt's words whole", LIMIT, async () => {
  const { create, sent } = await chainOf({ info: { token_bytes: 4 } });

  await create({ prompt: [65_536] });

  assert.match(instructionOf(sent.at(-1)), /200000000100$/);
});

test("a model with more than 65,536 words is sent a turn's words whole", LIMIT, async () => {
  const { story, sent } = await startedOn({ info: { token_bytes: 4 } });

  await story.append([151_935], 1);

  assert.equal(instructionOf(sent[0]), [APPEND, "0100", "7f510200"].join(""));
});

test("whoever speaks a turn signs it beside the owner, with their post-quantum key too", LIMIT, async () => {
  const { speaker, keys } = await speakerWithKey();
  const { story, sent, payer } = await startedOn({ keys });

  await story.append([2], 40, [speaker]);

  assert.deepEqual(signersOf(sent[0]), addressesOf(payer, speaker));
  assert.deepEqual(quantumSignersOf(sent[0]), [speaker.publicKey.toBase58()]);
});

test("whoever speaks first signs the new session's start, with their post-quantum key too", LIMIT, async () => {
  const { speaker, keys } = await speakerWithKey();
  const { create, sent, payer } = await chainOf({ keys });

  const story = await create({ cosigners: [speaker] });

  assert.deepEqual(signersOf(sent.at(-1)), addressesOf(payer, speaker, story.session));
  assert.deepEqual(quantumSignersOf(sent.at(-1)), [speaker.publicKey.toBase58()]);
});

test("a session is taken back to the number of words asked for", LIMIT, async () => {
  const { story, sent, payer, model } = await startedOn();

  assert.equal(await story.rewind(70_000), "signature 1");

  assert.equal(instructionOf(sent[0]), [REWIND, "70110100"].join(""));
  assert.deepEqual(accountsOf(sent[0], { story, model, payer }), ["session, written", "model", "payer, written"]);
});

test("closing a session found by its address gives back every deposit to the owner", LIMIT, async () => {
  const { story, llm, sent, payer, model } = await startedOn();
  const found = await StorySession.attach(llm, model, story.session);

  await found.close();

  assert.equal(instructionOf(sent[0]), CLOSE);
  assert.deepEqual(accountsOf(sent[0], { story, model, payer }), ["session, written", "payer, written", "payer, written", "cache 0, written", "cache 1, written", "cache 2, written"]);
  assert.deepEqual(signersOf(sent[0]), addressesOf(payer));
});
