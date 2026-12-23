import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import { chainSessions } from "../chain-sessions.ts";
import type { Llm, ModelInfo } from "../chain-sessions.ts";
import { fakeChain, modelAtAddress, modelInfo, newPayer } from "./fake-chain.ts";
import { readerSessionsFile } from "../kept-sessions.ts";
import * as lane from "../../../../packages/lane-client/lane.ts";
import story from "../../../../packages/model-client/index.cjs";

const SMOL = "You are a helpful AI assistant named SmolLM, trained by Hugging Face. Keep your answers short and clear.";
const QWEN = "You are Qwen, created by Alibaba Cloud. You are a helpful assistant. Keep your answers short and clear.";
const SAMPLING = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 };
const RUN_LIMIT_MS = 300_000;
const key = () => Keypair.generate().publicKey;
const hear = { onTokens: () => {}, onProgress: () => {} };

type Parts = Parameters<typeof chainSessions>[0];
type Kind = Parts["Session"];
type Session = Awaited<ReturnType<Kind["create"]>>;
type Turn = Parameters<Session["restart"]>[0];
type Seen = {
  logged: string[];
  made: ({ llm: Llm; model: object } & Turn)[];
  restarted: Turn[];
  appended: [number[], number][];
  ran: object[];
  attached: [Llm, string][];
  encoded: string[];
  models: [PublicKey, PublicKey][];
};
type Given = { onLane?: boolean; info?: Partial<ModelInfo>; file?: string | null; system?: string };

function readersOf(t: TestContext, { onLane = false, info = {}, ...given }: Given = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-chat-sessions-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "readers.json");
  const readers = newPayer();
  const chain = { node: { genesis: { genesis_blockhash: "g" } }, llm: newPayer(), model: { program: key(), address: key() } };
  const seen: Seen = { logged: [], made: [], restarted: [], appended: [], ran: [], attached: [], encoded: [], models: [] };
  const transactions = { made: "made", restarted: "restarted", appended: "appended" };
  const closed = new Set<string>();
  const sessionAt = (address: PublicKey): Session => ({
    session: address,
    lastTx: transactions.made,
    async restart(turn) {
      seen.restarted.push(turn);
      this.lastTx = transactions.restarted;
    },
    append: async (...turn) => {
      seen.appended.push(turn);
      return transactions.appended;
    },
    run: async (options) => {
      seen.ran.push(options);
      return "written" as unknown as Awaited<ReturnType<Session["run"]>>;
    },
    read: async () => {
      if (closed.has(address.toBase58())) throw new Error("no session there");
    },
  });
  const Session: Kind = {
    onLane,
    create: async (llm, model, turn) => {
      seen.made.push({ llm, model, ...turn });
      return sessionAt(key());
    },
    attach: async (llm, model, address) => {
      seen.attached.push([llm, address.toBase58()]);
      return sessionAt(address);
    },
  };
  const parts: Parts = {
    chain: () => chain,
    llm: () => readers,
    info: modelInfo({ name: "smollm2-360m-instruct", vocab: [[72], [105, 33]], max_seq: 1024, bos: 1, ...info }),
    enc: { encode: async (text) => (seen.encoded.push(text), [7]) },
    file,
    log: (line) => seen.logged.push(line),
    Session,
    modelAt: async (_info, program, address) => {
      seen.models.push([program, address]);
      return modelAtAddress({ program, address });
    },
    ...given,
  };
  const start = () => chainSessions(parts);
  const kept = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const keep = (value: unknown) => fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  const keptBy = (owner: Llm, more: object = {}) => ({ genesis: "g", maxSeq: 1024, owner: owner.payer.publicKey.toBase58(), sessions: [[0, key().toBase58()]], ...more });
  return { start, transactions, seen, file, dir, readers, chain, closed, kept, keep, keptBy, parts };
}

test("a session is made for the readers' key, with the prompt, the longest reply and how words are picked", async (t) => {
  const { start, seen, readers, chain } = readersOf(t);
  const { session, tx } = await (await start()).start({ i: 0 }, [1, 7], 192);
  const [made] = seen.made;
  assert.ok(made);
  const { llm, model, prompt, maxNew, sampling: { seed, ...sampling } } = made;
  assert.deepEqual([llm, model, prompt, maxNew, sampling, tx], [readers, chain.model, [1, 7], 192, SAMPLING, "made"]);
  assert.ok(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 48);
  assert.ok(session.length > 30);
});

test("a transaction that isn't known is told as none, for a new session, one that starts over and one that goes on", async (t) => {
  const { start, transactions } = readersOf(t);
  const sessions = await start();
  Object.assign(transactions, { made: undefined, restarted: undefined, appended: undefined });
  const asked = [await sessions.start({ i: 0 }, [1], 8), await sessions.start({ i: 0 }, [1], 8), await sessions.append({ i: 0 }, [1], 8)];
  assert.deepEqual(asked.map(({ tx }) => tx), [null, null, null]);
});

test("a session that exists starts over, goes on and writes for at most five minutes, at one address", async (t) => {
  const { start, seen } = readersOf(t);
  const sessions = await start();
  const slot = { i: 1 };
  const made = await sessions.start(slot, [1, 7], 192);
  const again = await sessions.start(slot, [1, 8], 100);
  const more = await sessions.append(slot, [9], 50);
  const written = await sessions.run(slot, hear);

  const [first] = seen.made;
  const [restarted] = seen.restarted;
  assert.ok(first && restarted);
  const { prompt, maxNew, sampling: { seed, ...sampling } } = restarted;
  assert.deepEqual([prompt, maxNew, sampling], [[1, 8], 100, SAMPLING]);
  assert.notEqual(seed, first.sampling.seed);
  assert.deepEqual([again, more], [{ session: made.session, tx: "restarted" }, { session: made.session, tx: "appended" }]);
  assert.deepEqual([seen.made.length, seen.appended, seen.ran, written], [1, [[[9], 50]], [{ ...hear, timeoutMs: RUN_LIMIT_MS }], "written"]);
});

test("only a slot with a session can go on, on the chain and on the one that stands in for it in tests", async (t) => {
  const { start, chain } = readersOf(t);
  const standIn = fakeChain();
  for (const [sessions, startAgain] of [[await start(), () => { chain.node.genesis.genesis_blockhash = "g2"; }], [standIn.b, () => { standIn.state.genesis = "g2"; }]] as const) {
    const slot = { i: 0 };
    const cannotGoOn = async () => {
      assert.equal(sessions.holds(slot), false);
      await assert.rejects(async () => sessions.append(slot, [9], 5));
      await assert.rejects(async () => sessions.run(slot, hear));
    };
    await cannotGoOn();
    await sessions.start(slot, [1], 5);
    assert.equal(sessions.holds(slot), true);
    sessions.forget(slot);
    await cannotGoOn();
    await sessions.start(slot, [1], 5);
    startAgain();
    await cannotGoOn();
  }
});

test("the sessions' addresses are kept in a file, and taken back after a restart", async (t) => {
  const { start, seen, readers, kept, dir } = readersOf(t);
  const first = await start();
  const zero = await first.start({ i: 0 }, [1], 8);
  const two = await first.start({ i: 2 }, [1], 8);
  assert.deepEqual(kept(), { genesis: "g", maxSeq: 1024, owner: readers.payer.publicKey.toBase58(), sessions: [[0, zero.session], [2, two.session]] });
  assert.deepEqual(fs.readdirSync(dir), ["readers.json"]);

  const restarted = await start();

  assert.deepEqual(seen.attached, [[readers, zero.session], [readers, two.session]]);
  assert.deepEqual([0, 1, 2].map((i) => restarted.holds({ i })), [true, false, true]);
  restarted.forget({ i: 0 });
  assert.deepEqual(kept().sessions, [[2, two.session]]);
});

test("a kept session whose account is gone is made again, and the others are taken back", async (t) => {
  const { start, closed, keep, keptBy, readers } = readersOf(t);
  const [gone, there] = [key().toBase58(), key().toBase58()];
  closed.add(gone);
  keep(keptBy(readers, { sessions: [[0, gone], [1, there]] }));
  const sessions = await start();
  assert.deepEqual([sessions.holds({ i: 0 }), sessions.holds({ i: 1 })], [false, true]);
});

test("sessions of another chain, another length or another key are let go", async (t) => {
  const { start, seen, keep, keptBy, readers, chain } = readersOf(t);
  for (const other of [keptBy(readers, { genesis: "g0" }), keptBy(readers, { maxSeq: 2048 }), keptBy(chain.llm), "{ cut off", "{}"]) {
    keep(other);
    await start();
  }
  assert.deepEqual(seen.attached, []);
});

test("a file that holds something else than sessions counts as none kept", async (t) => {
  const { start, seen, keep, keptBy, readers } = readersOf(t);
  for (const damaged of ["null", "7", keptBy(readers, { sessions: "none" }), keptBy(readers, { sessions: [[0]] }), keptBy(readers, { sessions: [["0", "x"]] }), keptBy(readers, { sessions: [[0, key().toBase58()], [1, "not an address"]] })]) {
    keep(damaged);
    assert.equal((await start()).holds({ i: 0 }), false, JSON.stringify(damaged));
  }
  assert.deepEqual(seen.attached, []);
});

test("a file from before owners were kept holds the story key's sessions", async (t) => {
  const { keep, keptBy, start, seen, parts, readers, chain } = readersOf(t);
  const { owner: _owner, ...old } = keptBy(chain.llm);
  keep(old);
  await start();
  assert.deepEqual(seen.attached, []);
  const { llm: _llm, ...withoutReaders } = parts;
  await chainSessions(withoutReaders);
  assert.deepEqual(seen.attached, [[chain.llm, old.sessions[0]?.[1]]]);
  assert.ok(readers);
});

test("with no file, sessions are made and none is kept", async (t) => {
  const { start, dir } = readersOf(t, { file: null });
  const sessions = await start();
  await sessions.start({ i: 0 }, [1], 8);
  sessions.forget({ i: 0 });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("sessions go on when their file can't be written, and the log says so", async (t) => {
  const { start, seen, file, kept } = readersOf(t);
  const sessions = await start();
  fs.mkdirSync(`${file}.tmp`);
  await sessions.start({ i: 0 }, [1], 8);
  assert.equal(sessions.holds({ i: 0 }), true);
  sessions.forget({ i: 0 });
  assert.equal(sessions.holds({ i: 0 }), false);
  assert.equal(seen.logged.length, 2);
  for (const line of seen.logged) assert.match(line, /^chats: the sessions' addresses weren't kept in .*readers\.json: EISDIR/);

  fs.rmdirSync(`${file}.tmp`);
  await sessions.start({ i: 0 }, [1], 8);
  assert.equal(kept().sessions.length, 1);
});

test("on a new chain the model is looked up again and only the new sessions are kept", async (t) => {
  const { start, seen, chain, kept } = readersOf(t);
  const sessions = await start();
  await sessions.start({ i: 0 }, [1], 8);
  await sessions.start({ i: 1 }, [1], 8);
  chain.node.genesis.genesis_blockhash = "g2";
  chain.model = { program: key(), address: key() };
  const { session } = await sessions.start({ i: 1 }, [1], 8);
  assert.deepEqual([kept().genesis, kept().sessions], ["g2", [[1, session]]]);
  assert.equal(seen.models.length, 2);
  assert.deepEqual(seen.models[1], [chain.model.program, chain.model.address]);
});

test("each model starts from its own family's system message, in the chat format its file gives", async (t) => {
  for (const [info, given, tokens, said] of [
    [{ name: "qwen3-4b-instruct-2507", bos: 151643, chat_first: "<|im_start|>system\n", chat_reply: "" }, {}, [151643, 7], `<|im_start|>system\n${QWEN}`],
    [{ chat_first: "system\n", chat_reply: "" }, {}, [1, 7], `system\n${SMOL}`],
    [{}, {}, [1, 7], `system\n${SMOL}`],
    [{ name: "Qwen-anything" }, {}, [1, 7], `system\n${QWEN}`],
    [{}, { system: "Be brief." }, [1, 7], "system\nBe brief."],
  ] as const) {
    const { start, seen } = readersOf(t, { info, ...given });
    assert.deepEqual([(await start()).systemIds, seen.encoded], [tokens, [said]]);
  }
});

test("a message is put in the chat format, and a model that thinks first opens with an empty thought", async (t) => {
  const plain = readersOf(t);
  await (await plain.start()).turnIds("Hi");
  assert.equal(plain.seen.encoded.at(-1), "<|im_end|>\n<|im_start|>user\nHi<|im_end|>\n<|im_start|>assistant\n");
  const thinking = readersOf(t, { info: { chat_reply: "<think>\n\n</think>\n\n" } });
  await (await thinking.start()).turnIds("Hi");
  assert.equal(thinking.seen.encoded.at(-1), "<|im_end|>\n<|im_start|>user\nHi<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n");
});

test("a word piece is its bytes, and one the model doesn't have is none", async (t) => {
  const sessions = await readersOf(t).start();
  assert.deepEqual([0, 1, 2].map((token) => sessions.piece(token).toString()), ["H", "i!", ""]);
});

test("whether replies come from the model lane is the session's to say", async (t) => {
  for (const onLane of [true, false]) assert.equal((await readersOf(t, { onLane }).start()).lane, onLane);
});

test("the chain's side can't be built without its kind of session and where a model is", async (t) => {
  const { parts } = readersOf(t);
  for (const missing of ["Session", "modelAt"]) await assert.rejects(chainSessions({ ...parts, [missing]: undefined }), /needs Session and modelAt/);
});

test("a reply's end reads the same from a Step session and a lane conversation", () => {
  assert.deepEqual([(story as typeof story & Pick<typeof lane, "DONE">).DONE, lane.DONE], [{ running: 0, ended: 1, full: 2, limit: 3 }, { running: 0, ended: 1, full: 2, limit: 3 }]);
});

test("the first model's sessions are kept in the file named, and each other model's beside it", () => {
  assert.equal(readerSessionsFile("/d/sessions.json", "small", 0), "/d/sessions.json");
  assert.equal(readerSessionsFile("/d/sessions.json", "big", 1), "/d/sessions-big.json");
  assert.equal(readerSessionsFile("/d/sessions", "big", 1), "/d/sessions-big");
  assert.equal(readerSessionsFile(null, "big", 1), null);
});
