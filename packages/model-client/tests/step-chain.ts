import http from "node:http";
import { Keypair } from "@solana/web3.js";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import type { PublicKey } from "@solana/web3.js";
import { ChatModel, StorySession } from "../session.ts";
import type { ModelFile } from "../session.ts";
import type { Llm } from "../chain.ts";
import { found } from "../../../tests/shared/found.ts";

type Turn = { prompt: number[]; reply: Iterable<number>; maxNew?: number; unitsOf?: (step: number) => number | null; landsAt?: (read: number) => number };
type Call = { id: number; params: [transaction: string, ...unknown[]] };
type Account = { owner: PublicKey; data: Buffer };
type Connection = {
  rpcEndpoint: string;
  getSlot: () => Promise<number>;
  getLatestBlockhash: () => Promise<{ blockhash: string }>;
  getSignatureStatuses: (signatures: [string]) => Promise<{ value: ({ slot: number } | null)[] }>;
  getAccountInfo: () => Promise<Account | null>;
};
type Listener = { onTokens?: (tokens: number[]) => void; onProgress?: (progress: { sent: number; writing: boolean }) => void; timeoutMs?: number };
export type Story = Pick<StorySession, "session" | "read" | "text"> & { run: (listener: Listener) => Promise<{ tokens: number[]; done: number; replans: number }> };
type Instruction = { keys: { pubkey: PublicKey }[] };

const AUTHORITY_BYTES = 32;
const TOKENS_AT = 44;
const MAX_SEQ = 256;
const LAYERS = 2;
const BYTE_WORDS = 256;
const UNITS_A_STEP = 8;
const RUNNING = 0;
const ENDED = 1;
const LIMIT = 3;
const EACH_WHOLE = () => UNITS_A_STEP;
const TWO_A_READ = () => 2;

const SMALL_MODEL = {
  n_layers: LAYERS,
  part_layers: LAYERS,
  max_seq: MAX_SEQ,
  tokens_offset: TOKENS_AT,
  head_len: TOKENS_AT + 4 * MAX_SEQ,
  kv_parts: [1],
  parts: [1, 1, 1, 1, 1],
  layer_parts: [[1], [2]],
  emb_parts: [3, 4],
  emb_cols: BYTE_WORDS / 2,
  classifier_parts: [3, 4],
  vocab: Array.from({ length: BYTE_WORDS }, (_, byte) => [byte]),
};

class StepChain {
  model: ChatModel;
  reply: number[];
  unitsOf: (step: number) => number | null;
  landsAt: (read: number) => number;
  reads: number;
  mostWaiting: number;
  queue: { signature: string; units: number; accounts: Set<string> }[];
  landed: Set<string>;
  sent: number;
  state: { pos: number; layer: number; nPrompt: number; done: number; stopAt: number; tokens: number[] };

  constructor(model: ChatModel, { prompt, reply, maxNew = MAX_SEQ, unitsOf = EACH_WHOLE, landsAt = TWO_A_READ }: Turn) {
    this.model = model;
    this.reply = [...reply];
    this.unitsOf = unitsOf;
    this.landsAt = landsAt;
    this.reads = 0;
    this.mostWaiting = 0;
    this.queue = [];
    this.landed = new Set();
    this.sent = 0;
    this.state = { pos: 0, layer: 0, nPrompt: prompt.length, done: RUNNING, stopAt: prompt.length + maxNew, tokens: [...prompt] };
  }

  take({ id, params: [transaction] }: Call): object {
    const n = (this.sent += 1);
    const units = this.unitsOf(n);
    if (units === null) return { id, error: { code: -32002, message: "refused" } };
    this.queue.push({ signature: `step ${n}`, units, accounts: new Set(JSON.parse(Buffer.from(transaction, "base64").toString())) });
    this.mostWaiting = Math.max(this.mostWaiting, this.queue.length);
    return { id, result: `step ${n}` };
  }

  land(): void {
    this.reads += 1;
    for (const { signature, units, accounts } of this.queue.splice(0, this.landsAt(this.reads))) {
      this.landed.add(signature);
      for (let unit = 0; unit < units && this.runUnit(accounts); unit++);
    }
  }

  runUnit(accounts: Set<string>): boolean {
    const { state, model } = this;
    const isWriting = state.pos + 1 >= state.nPrompt;
    const read = model.unitParts(state.layer, isWriting, state.tokens[state.pos] ?? null);
    const hasWhatItReads = read.every((part: number) => accounts.has(found(model.parts[part - 1]).toBase58()));
    if (state.done !== RUNNING || !hasWhatItReads) return false;
    const units = LAYERS + (isWriting ? model.classifierUnits : 1);
    state.layer += 1;
    if (state.layer < units) return true;
    if (isWriting && !this.pick()) return false;
    state.pos += 1;
    state.layer = 0;
    return !isWriting;
  }

  pick(): boolean {
    const { state } = this;
    const next = this.reply.shift();
    if (next === undefined) {
      state.done = ENDED;
      return false;
    }
    state.tokens.push(next);
    if (state.tokens.length >= state.stopAt) state.done = LIMIT;
    return true;
  }

  account(): Account {
    const { pos, layer, nPrompt, done, stopAt, tokens } = this.state;
    const body = Buffer.alloc(this.model.info.head_len);
    const fields: [at: number, value: number][] = [[4, MAX_SEQ], [8, pos], [12, layer], [16, tokens.length], [20, nPrompt], [24, done], [36, stopAt]];
    fields.forEach(([at, value]) => body.writeUInt32LE(value, at));
    const wide = this.model.info.token_bytes === 4;
    tokens.forEach((token, i) => (wide ? body.writeUInt32LE(token, TOKENS_AT + 4 * i) : body.writeUInt16LE(token, TOKENS_AT + 2 * i)));
    return { owner: this.model.program, data: Buffer.concat([Buffer.alloc(AUTHORITY_BYTES), body]) };
  }
}

async function rpcOf(t: TestContext, chain: StepChain): Promise<string> {
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.end(JSON.stringify(JSON.parse(body).map((call: Call) => chain.take(call))));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function turnOn(t: TestContext, { info = {}, ...turn }: Turn & { info?: object }): Promise<{ chain: StepChain; connection: Connection; story: Story }> {
  const [program, address, session, payer] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const model = await ChatModel.at({ ...SMALL_MODEL, ...info } as unknown as ModelFile, program.publicKey, address.publicKey);
  const chain = new StepChain(model, turn);
  const connection: Connection = {
    rpcEndpoint: await rpcOf(t, chain),
    getSlot: async () => 1,
    getLatestBlockhash: async () => ({ blockhash: "a blockhash" }),
    getSignatureStatuses: async ([signature]) => ({ value: [chain.landed.has(signature) ? { slot: 1 } : null] }),
    getAccountInfo: async () => (chain.land(), chain.account()),
  };
  const accountsIn = (instructions: Instruction[]) => instructions.flatMap(({ keys }) => keys.map(({ pubkey }) => pubkey.toBase58()));
  const llm = { connection, payer, stepPayer: payer, ix: (_tag: number, _body: Buffer, keys: Instruction["keys"]) => ({ keys }), build: (instructions: Instruction[]) => ({ serialize: () => Buffer.from(JSON.stringify(accountsIn(instructions))) }) };
  return { chain, connection, story: await StorySession.attach(llm as unknown as Llm, model, session.publicKey) };
}
