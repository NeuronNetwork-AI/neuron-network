// Checks a story the model wrote on Solana, from the chain alone.
//
//   npm run model:replay                                    # the first story, on Solana's devnet
//   npm run model:replay -- --session <address> [--cluster devnet|mainnet-beta|localnet] [--url <rpc>]
//
// It needs Rust and Node, and nothing else: no npm install, no weights from packages/model/scripts/fetch.sh.
// Everything it compares comes from the cluster's RPC and from the code in this repository.
//
// What it reads from the cluster:
//   - every transaction on the session's address: StartSession (the prompt, and how words are
//     picked) and each Step's log (the word pieces it wrote, how many units it ran, where the
//     story stood afterwards);
//   - the model account StartSession names: its bytes, and the fingerprint the program stored;
//   - the session account, if it hasn't been closed.
// What it does with them:
//   1. hashes the model's bytes and compares the result with the stored fingerprint;
//   2. starts a session here with those bytes and that prompt, and runs the program's own unit
//      loop on it (`neuron-llm replay`, the same integer code the program is built from);
//   3. goes through the Steps in order: for the number of units a Step says it ran, this
//      machine must write the same word pieces and stand at the same position;
//   4. compares the session account's bytes with the session this machine ends with.
// It exits 0 if all of it is the same, 1 if anything differs, 2 if it couldn't finish.
//
// It replays a story started with StartSession and written with Step, on a model kept in one
// account: what packages/model/scripts/run-chain.ts writes on Solana. The live story's sessions on Neuron Network
// (StartSessionWith, Append, a model in parts) aren't covered.
//
// The accounts are compared first, from the story's oldest transaction and the two accounts:
// that takes a few seconds. Reading every transaction takes longer on Solana's public
// endpoints, which answer ten getTransaction calls every ten seconds: about five minutes for
// the first story's 275. An RPC of your own (--url) reads them in well under a minute.
//
// Options: --quick (the accounts only), --rate N (requests a second: 1 on a public endpoint,
// 20 with --url), --keep DIR (keep the model's bytes, the Steps as read, and the session from
// the chain and from here).

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { arg, isCommand } from "./options.ts";

export type Account = { owner: string; lamports: number; data: Buffer };
type Instruction = { program: string; accounts: string[]; data: Buffer };
export type Tx = { signature: string; slot: number; time: number | null; failed: boolean; fee: number; compute: number; logs: string[]; instructions: Instruction[] };
export type Source = { account(addr: string): Promise<Account | null>; signatures(addr: string): Promise<string[]>; transaction(signature: string): Promise<Tx> };
export type Start = { maxSeq: number; temp: number; minP: number; seed: bigint; prompt: number[] };
type StepLog = { units: number; tokens: number; pos: number; done: number; lines: string[] };
export type Step = StepLog & { signature: string };
type Story = { program: string; model: string; authority: string; start: Start; steps: (Step & { slot: number })[]; closed: boolean; failed: number; starts: number };
type Started = "program" | "model" | "authority" | "start";
type StoryDraft = Omit<Story, Started> & { [Part in Started]: Story[Part] | null };
type ModelRead = { wrong: string[]; blob?: undefined; stored?: undefined } | { blob: Buffer; stored: string; hash: string; wrong: string[] };
export type Run = { trace: string; pieces: Buffer[]; tokens: number[]; done: number; prompt: Buffer; session: Buffer; byKind: Buffer; layout: { x: number; tokens: number; kv: number; len: number } };
type Difference = { index: number; signature: string; why: string[] };
type SessionCompared = { same: true; order: "layer" | "kind"; why?: undefined } | { same: false; why: string; order?: undefined };
type Totals = { failed: number; steps: number; idle: number; unitsOnChain: number; piecesOnChain: number; compute: number; computeMax: number; fees: number; slots: [first: number, last: number]; blocks: number; seconds: number | null; began: string | null };
type Facts = { session: string; transactions: number; program?: string; model?: string; modelBytes?: number; fingerprint?: string; units?: number; pieces?: number; text?: string; sessionBytes?: number; cacheOrder?: string | null } & Partial<Totals>;
type Reading = { run: Run | null; wrong: string[]; over?: boolean | null; later?: true };
type CheckOptions = { source: Source; session: string; cli?: string; dir: string; quick?: boolean; perSecond?: number; say?: (line: string) => unknown; progress?: (line: string) => unknown };
type Checked = { same: boolean; wrong: string[]; facts: Facts };
type Answer = Pick<Response, "status" | "ok" | "json"> & { headers: { get(name: string): string | null } };
export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<Answer>;
type RpcOptions = { rate?: number; tries?: number; timeoutMs?: number; fetch?: Fetcher; wait?: (ms: number) => Promise<unknown> };
type Caller = { host: string; url: string; call(method: string, params: unknown[]): Promise<unknown> };
type RawInstruction = { programIdIndex: number; accounts: number[]; data: string };
type RawTransaction = {
  slot: number;
  blockTime: number | null;
  meta: { err: unknown; fee: number; computeUnitsConsumed?: number; logMessages?: string[] | null; loadedAddresses?: { writable?: string[]; readonly?: string[] } };
  transaction: { message: { accountKeys: string[]; instructions: RawInstruction[] } };
};

const REPO = path.resolve(import.meta.dirname, "../../..");
export const CLI = path.join(REPO, "packages/model/target/release/neuron-llm");
/** The model's first story on Solana's devnet (2026-11-21). */
export const FIRST_STORY = "4pRrT19FnT8yGGDVRpTkXcGfkfT37HYLuWFYAgEjUSK1";
const URLS: Readonly<Record<string, string>> = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com", localnet: "http://127.0.0.1:8899" };

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
// apps/chain/programs/neuron_llm: account layouts and instruction tags.
const MODEL_HEADER = 96;
const MODEL = { magic: "NMDL", state: 4, blobLen: 8, nParts: 12, hash: 48, final: 1 };
const SESSION_PREFIX = 32;
const SESSION = { magic: "NSS1", done: 24 };
const TAG = { StartSession: 3, Step: 4, CloseSession: 6 };
const NAMES = ["InitModel", "WriteModel", "FinalizeModel", "StartSession", "Step", "CloseModel", "CloseSession", "SealModel", "Append", "StartSessionWith", "Rewind", "StepInPlace"];
const DONE: Readonly<Record<number, string>> = { 1: "the model ended the story", 2: "the session was full", 3: "it reached its limit of new word pieces" };

/** Something this script doesn't replay, or couldn't read: exit 2, not a difference. */
export class CantReplay extends Error {
  declare readonly none?: true;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const num = (n: number) => Number(n).toLocaleString("en-US");
const short = (s: string) => (s.length > 20 ? `${s.slice(0, 8)}…${s.slice(-4)}` : s);
const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** The bytes of a base58 string (an address, or an instruction's data as the RPC gives it). */
export function base58(text: string): Buffer {
  let n = 0n;
  for (const c of text) {
    const i = B58.indexOf(c);
    if (i < 0) throw new CantReplay(`"${text}" isn't base58`);
    n = n * 58n + BigInt(i);
  }
  const zeros = text.length - text.replace(/^1+/, "").length;
  const hex = n === 0n ? "" : n.toString(16);
  return Buffer.concat([Buffer.alloc(zeros), Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex")]);
}

/** An address as its 32 bytes. */
export function address(text: unknown): Buffer {
  const b = base58(String(text));
  if (b.length !== 32) throw new CantReplay(`"${text}" isn't a Solana address`);
  return b;
}

// ---- reading a cluster ---------------------------------------------------------------

/** An RPC's host, for messages: a URL often carries an API key, so it is never printed whole. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    throw new CantReplay("--url isn't a URL");
  }
}

/**
 * JSON-RPC over HTTP, one request at a time and no faster than `rate` a second. A rate limit,
 * a server error or a dropped connection is tried again, waiting longer each time.
 */
export class Rpc {
  readonly url: string;
  readonly host: string;
  readonly gap: number;
  readonly tries: number;
  readonly timeoutMs: number;
  readonly fetch: Fetcher;
  readonly wait: (ms: number) => Promise<unknown>;
  next = 0;
  sent = 0;

  constructor(url: string, { rate = 3, tries = 8, timeoutMs = 30_000, fetch: f = globalThis.fetch, wait = sleep }: RpcOptions = {}) {
    this.url = url;
    this.host = hostOf(url);
    this.gap = rate > 0 ? 1000 / rate : 0;
    this.tries = tries;
    this.timeoutMs = timeoutMs;
    this.fetch = f;
    this.wait = wait;
  }

  async call(method: string, params: unknown[]): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      const now = Date.now();
      if (this.next > now) await this.wait(this.next - now);
      this.next = Math.max(now, this.next) + this.gap;
      this.sent += 1;
      let why: string;
      let pause = Math.min(15_000, 500 * 2 ** (attempt - 1));
      try {
        const res = await this.fetch(this.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.status === 429 || res.status >= 500) {
          const after = Number(res.headers && res.headers.get && res.headers.get("retry-after"));
          if (after > 0) pause = Math.min(30_000, after * 1000);
          why = `HTTP ${res.status}`;
        } else if (!res.ok) {
          throw new CantReplay(`${method}: the RPC answered HTTP ${res.status}`);
        } else {
          const out = (await res.json()) as { result?: unknown; error?: { code: number; message: string } };
          if (!out.error) return out.result;
          // -32005: the node is behind or busy. Anything else won't change on a second try.
          if (out.error.code !== -32005) throw new CantReplay(`${method}: ${out.error.message}`);
          why = out.error.message;
        }
      } catch (e) {
        if (e instanceof CantReplay) throw e;
        // Never the error's own text for a bad URL: it would repeat the URL.
        const { name, cause } = e as Error & { cause?: { code?: string } };
        why = name === "TimeoutError" ? `no answer in ${this.timeoutMs / 1000} s` : cause && cause.code ? `the connection failed (${cause.code})` : "the connection failed";
      }
      if (attempt >= this.tries) throw new CantReplay(`${method}: ${why}, ${this.tries} times. The RPC at ${this.host} may be limiting requests: try again, lower --rate, or give another --url.`);
      await this.wait(pause);
    }
  }
}

/** What the check reads, from a cluster's RPC. Tests give it the same three functions. */
export function cluster(rpc: Caller): Source {
  return {
    /** An account's owner and bytes, or null if there is none. */
    async account(addr) {
      const r = (await rpc.call("getAccountInfo", [addr, { encoding: "base64", commitment: "finalized" }])) as { value: { owner: string; lamports: number; data: [bytes: string, encoding: string] } | null } | null;
      return r && r.value ? { owner: r.value.owner, lamports: r.value.lamports, data: Buffer.from(r.value.data[0], "base64") } : null;
    },
    /** Every transaction that names the address, oldest first. */
    async signatures(addr) {
      const all: { signature: string }[] = [];
      for (let before: string | undefined; ; ) {
        const page = (await rpc.call("getSignaturesForAddress", [addr, { limit: 1000, before, commitment: "finalized" }])) as { signature: string }[];
        all.push(...page);
        if (page.length < 1000) break;
        before = page[page.length - 1]?.signature;
      }
      return all.reverse().map((s) => s.signature);
    },
    /** One transaction: whether it went through, what it cost, its log and its instructions. */
    async transaction(signature) {
      const r = (await rpc.call("getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "finalized" }])) as RawTransaction | null;
      if (!r) throw new CantReplay(`the RPC at ${rpc.host} doesn't have transaction ${signature} any more. Give a --url that keeps the cluster's history.`);
      const loaded = r.meta.loadedAddresses || {};
      const keys = [...r.transaction.message.accountKeys, ...(loaded.writable || []), ...(loaded.readonly || [])];
      const keyAt = (i: number) => keys[i] as string;
      return {
        signature,
        slot: r.slot,
        time: r.blockTime,
        failed: r.meta.err !== null,
        fee: r.meta.fee,
        compute: r.meta.computeUnitsConsumed || 0,
        logs: r.meta.logMessages || [],
        instructions: r.transaction.message.instructions.map((ix) => ({ program: keyAt(ix.programIdIndex), accounts: ix.accounts.map(keyAt), data: base58(ix.data) })),
      };
    },
  };
}

// ---- what the chain recorded -----------------------------------------------------------

/** StartSession's data: the session's size, how words are picked, and the prompt. */
export function parseStart(data: Buffer): Start {
  if (data.length < 21 || (data.length - 19) % 2) throw new CantReplay("StartSession's data is cut short");
  const prompt: number[] = [];
  for (let o = 19; o < data.length; o += 2) prompt.push(data.readUInt16LE(o));
  return { maxSeq: data.readUInt16LE(1), temp: data.readUInt32LE(3), minP: data.readUInt32LE(7), seed: data.readBigUInt64LE(11), prompt };
}

/**
 * A transaction's log, cut into the program's own calls: for each top-level call of
 * `program`, in order, the lines it logged itself.
 */
export function callsOf(logs: string[], program: string): string[][] {
  const calls: string[][] = [];
  let depth = 0;
  let own: string[] | null = null;
  for (const line of logs) {
    if (line.startsWith("Program log: ")) {
      if (own && depth === 1) own.push(line.slice("Program log: ".length));
      continue;
    }
    const invoke = /^Program (\S+) invoke \[(\d+)\]$/.exec(line);
    if (invoke) {
      depth = Number(invoke[2]);
      if (depth === 1) {
        own = invoke[1] === program ? [] : null;
        if (own) calls.push(own);
      }
    } else if (/^Program \S+ (success$|failed: )/.test(line)) {
      depth -= 1;
      if (depth <= 0) own = null;
    }
  }
  return calls;
}

/** What a Step logged: the word pieces, then `units U tokens T pos P done D`. */
export function parseStep(lines: string[]): StepLog {
  const m = /^units (\d+) tokens (\d+) pos (\d+) done (\d+)$/.exec(lines[lines.length - 1] || "");
  if (!m) throw new CantReplay("a Step's log has no summary line (was the log cut short?)");
  return { units: Number(m[1]), tokens: Number(m[2]), pos: Number(m[3]), done: Number(m[4]), lines: lines.slice(0, -1) };
}

/**
 * The story a session's transactions tell: its last StartSession and every Step after it,
 * in order. Transactions that failed changed nothing and are only counted.
 */
export function storyOf(txs: Tx[], session: string): Story {
  const story: StoryDraft = { program: null, model: null, authority: null, start: null, steps: [], closed: false, failed: 0, starts: 0 };
  for (const tx of txs) {
    if (tx.failed) {
      story.failed += 1;
      continue;
    }
    const mine = tx.instructions.filter((ix) => ix.accounts[0] === session && ix.program !== SYSTEM_PROGRAM);
    const [first] = mine;
    if (!first) continue;
    const program = (story.program ??= first.program);
    const calls = callsOf(tx.logs, program);
    const own = tx.instructions.filter((ix) => ix.program === program);
    if (calls.length !== own.length) throw new CantReplay(`transaction ${tx.signature}: its log shows ${calls.length} calls of the program and it has ${own.length}`);
    own.forEach((ix, i) => {
      if (ix.accounts[0] !== session) return;
      const tag = ix.data[0] ?? -1;
      if (tag === TAG.StartSession) {
        Object.assign(story, { start: parseStart(ix.data), model: ix.accounts[1], authority: ix.accounts[2], steps: [], closed: false });
        story.starts += 1;
      } else if (tag === TAG.Step) {
        if (!story.start) throw new CantReplay(`transaction ${tx.signature} is a Step before any StartSession: the RPC didn't return the session's first transactions`);
        if (ix.accounts[1] !== story.model) throw new CantReplay(`transaction ${tx.signature} steps the session with another model account (${ix.accounts[1]})`);
        story.steps.push({ signature: tx.signature, slot: tx.slot, ...parseStep(calls[i] ?? []) });
      } else if (tag === TAG.CloseSession) {
        story.closed = true;
      } else {
        throw new CantReplay(`${session} isn't a story this script can replay: transaction ${tx.signature} is ${NAMES[tag] || `instruction ${ix.data[0]}`}, and it replays StartSession and Step only.`);
      }
    });
  }
  // `none`: nothing here rules a story out, there just isn't one in these transactions.
  if (!story.start) throw Object.assign(new CantReplay(`no StartSession for ${session} among ${txs.length} transactions. Is this a story's address, on this cluster?`), { none: true });
  return story as Story;
}

/** The model account: its bytes, the fingerprint stored with it, and anything wrong with it. */
export function readModel(account: Pick<Account, "owner" | "data"> | null, program: string): ModelRead {
  const wrong: string[] = [];
  if (!account) return { wrong: ["the model account doesn't exist on this cluster"] };
  const d = account.data;
  if (account.owner !== program) wrong.push(`the model account belongs to ${account.owner}, not to the program that wrote the story`);
  if (d.length < MODEL_HEADER || d.subarray(0, 4).toString("latin1") !== MODEL.magic) return { wrong: [...wrong, "the model account doesn't hold a model"] };
  if (d.readUInt32LE(MODEL.nParts) > 1) throw new CantReplay("this model is kept in several accounts. This script replays a model kept in one.");
  const blob = d.subarray(MODEL_HEADER);
  const stored = d.subarray(MODEL.hash, MODEL.hash + 32).toString("hex");
  const hash = sha256(blob);
  if (d.readUInt32LE(MODEL.state) !== MODEL.final) wrong.push("the model isn't locked: its bytes can still be changed");
  if (d.readUInt32LE(MODEL.blobLen) !== blob.length) wrong.push(`the model's header says ${num(d.readUInt32LE(MODEL.blobLen))} bytes and the account holds ${num(blob.length)}`);
  if (hash !== stored) wrong.push(`the model's bytes hash to ${hash}, and the fingerprint stored with it is ${stored}`);
  return { blob, stored, hash, wrong };
}

// ---- the same run, here ----------------------------------------------------------------

/** Runs `neuron-llm replay` and reads what it printed and wrote. */
export function runHere({ cli = CLI, dir, blob, model, start, units = null }: { cli?: string; dir: string; blob: Buffer; model: string; start: Start; units?: number | null }): Run {
  if (!fs.existsSync(cli)) throw new CantReplay(`${path.relative(process.cwd(), cli)} isn't built. Run: npm run model:replay (or cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-llm)`);
  const files = { blob: path.join(dir, "model.nllm"), session: path.join(dir, "session.here"), byKind: path.join(dir, "session.here.by-kind") };
  fs.writeFileSync(files.blob, blob);
  const args = ["replay", "--blob", files.blob, "--tag", address(model).toString("hex"), "--max-seq", String(start.maxSeq), "--prompt", start.prompt.join(",")];
  args.push("--temp-q16", String(start.temp), "--min-p-q16", String(start.minP), "--seed", String(start.seed), "--session-out", files.session, "--by-kind-out", files.byKind);
  if (units !== null) args.push("--units", String(units));
  let out: string;
  try {
    out = execFileSync(cli, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 }).toString();
  } catch (e) {
    throw new CantReplay(`the model couldn't be run from the chain's bytes: ${String((e as { stderr?: Buffer }).stderr || (e as Error).message).trim()}`);
  }
  const run: Pick<Run, "trace" | "tokens" | "done" | "layout"> & { pieces: string[]; prompt: string } = JSON.parse(out);
  return { ...run, pieces: run.pieces.map((h) => Buffer.from(h, "hex")), prompt: Buffer.from(run.prompt, "hex"), session: fs.readFileSync(files.session), byKind: fs.readFileSync(files.byKind) };
}

const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The log lines the program writes for a word piece: its text, or its bytes one a line. */
export function linesFor(piece: Buffer): string[] {
  try {
    return [strict.decode(piece)];
  } catch {
    return [...piece].map((b) => `<0x${b.toString(16).toUpperCase().padStart(2, "0")}>`);
  }
}

/**
 * Goes through the Steps in order against the run made here. For the units a Step says it
 * ran, the run must give the word pieces the Step logged, the position it reported, and the
 * same word on whether the story is over. Returns what differs, Step by Step.
 */
export function compareSteps(steps: Step[], run: Pick<Run, "trace" | "pieces" | "done">): { differ: Difference[]; units: number; pieces: number; pos: number; ended: number } {
  const differ: Difference[] = [];
  let unit = 0;
  let piece = 0;
  let pos = 0;
  let ended = 0;
  steps.forEach((s, index) => {
    const why: string[] = [];
    const ran = run.trace.slice(unit, unit + s.units);
    if (ran.length < s.units) why.push(`it ran ${s.units} units, and this machine had ${ran.length} left to run`);
    const picked = [...ran].filter((c) => c === "T").length;
    const lines = run.pieces.slice(piece, piece + picked).flatMap(linesFor);
    unit += ran.length;
    piece += picked;
    pos += [...ran].filter((c) => c !== "L" && c !== "C").length;
    if (s.tokens !== picked) why.push(`it wrote ${s.tokens} word pieces, and this machine writes ${picked}`);
    if (s.lines.length !== lines.length || s.lines.some((l, i) => l !== lines[i])) why.push(`it logged ${JSON.stringify(s.lines)}, and this machine writes ${JSON.stringify(lines)}`);
    if (s.pos !== pos) why.push(`it left the story at position ${s.pos}, and this machine is at ${pos}`);
    if (s.done !== 0) {
      if (unit < run.trace.length) why.push("it says the story is over, and this machine still has units to run");
      else if (s.done !== run.done) why.push(`it says the story ended because ${DONE[s.done] || s.done}, and here ${DONE[run.done] || "it hasn't ended"}`);
      ended = s.done;
    } else if (ended) {
      why.push("it says the story is running, after an earlier Step said it was over");
    }
    if (why.length) differ.push({ index, signature: s.signature, why });
  });
  return { differ, units: unit, pieces: piece, pos, ended };
}

/** The session account's bytes against the session made here, in today's cache order or the first story's. */
export function compareSession(account: Pick<Account, "data">, run: Pick<Run, "session" | "byKind" | "layout">): SessionCompared {
  const body = account.data.subarray(SESSION_PREFIX);
  if (body.equals(run.session)) return { same: true, order: "layer" };
  if (body.equals(run.byKind)) return { same: true, order: "kind" };
  if (body.length !== run.session.length) return { same: false, why: `the account holds ${num(body.length)} bytes after its owner's address, and a session for this story is ${num(run.session.length)}` };
  let at = 0;
  while (body[at] === run.session[at]) at += 1;
  const { x, tokens, kv } = run.layout;
  const where = at < x ? "its header" : at < tokens ? "the numbers carried between layers" : at < kv ? "its word pieces" : "its cache of keys and values";
  let n = 0;
  for (let i = at; i < body.length; i++) n += Number(body[i] !== run.session[i]);
  return { same: false, why: `${num(n)} of ${num(body.length)} bytes differ, the first at byte ${num(at)}, in ${where}` };
}

// ---- the whole check -------------------------------------------------------------------

/** Whether two readings of a story start the same session on the same model. */
export function sameStart(a: Story, b: Story): boolean {
  const key = (s: Story) => JSON.stringify([s.model, s.start.maxSeq, s.start.temp, s.start.minP, String(s.start.seed), s.start.prompt]);
  return key(a) === key(b);
}

/**
 * Reads a story from `source`, runs it again here, and compares. `say` gets each line of the
 * report, `progress` a line that is overwritten. `quick` stops after the accounts, without
 * reading every transaction. `perSecond` is how fast `source` reads, for the notice about
 * how long that will take. Returns `{ same, wrong, facts }`.
 *
 * The accounts come first: the oldest transaction starts the story, so with it, the model
 * account and the session account, the whole result can be compared in a few requests. The
 * transactions then show how the story got there, Step by Step.
 */
export async function check({ source, session, cli = CLI, dir, quick = false, perSecond = 0, say = () => {}, progress = () => {} }: CheckOptions): Promise<Checked> {
  address(session);
  const sigs = await source.signatures(session);
  const [oldest] = sigs;
  if (oldest === undefined) throw new CantReplay(`no transactions name ${session} on this cluster`);
  const facts: Facts = { session, transactions: sigs.length };
  const mark = (good: boolean, text: string) => say(`  ${good ? "same     " : "DIFFERENT"}  ${text}`);
  const read = new Map<string, Account | null>();
  const account = async (addr: string) => {
    const known = read.get(addr);
    if (known !== undefined) return known;
    const account = await source.account(addr);
    read.set(addr, account);
    return account;
  };

  /**
   * The model and the session account against a run made here: to the story's end, or for
   * `units` units if it isn't finished. Returns the run and what is wrong (null and why, if
   * there is no run to make yet).
   */
  let shown: Story | null = null;
  const accounts = async (story: Story, units?: number | null): Promise<Reading> => {
    const wrong: string[] = [];
    const { start } = story;
    const model = readModel(await account(story.model), story.program);
    wrong.push(...model.wrong);
    // Said once for a story, even when its run has to wait for the Steps.
    if (!shown || !sameStart(shown, story)) {
      shown = story;
      Object.assign(facts, { program: story.program, model: story.model });
      say(`program  ${story.program}`);
      say(`model    ${story.model}`);
      if (model.blob) say(`  the model: ${num(model.blob.length)} bytes${model.wrong.length ? "" : ", locked"}`);
      say(`  the prompt: ${start.prompt.length} word pieces, room for ${start.maxSeq}, ${start.temp === 0 ? "the top choice at every step" : `a draw at temperature ${(start.temp / 65536).toFixed(2)} from seed ${start.seed}`}`);
    }
    if (!model.blob) return { run: null, wrong };
    Object.assign(facts, { modelBytes: model.blob.length, fingerprint: model.stored });
    const acct = await account(session);
    if (acct && acct.owner !== story.program) wrong.push(`the session account belongs to ${acct.owner}, not to the program that wrote the story`);
    const over = acct && acct.data.length >= SESSION_PREFIX + 28 ? acct.data.readUInt32LE(SESSION_PREFIX + SESSION.done) !== 0 : null;
    // Before the Steps are read, only a finished story with its account still open can be run.
    if (units === undefined && !over) return { run: null, wrong, over, later: true };
    const run = runHere({ cli, dir, blob: model.blob, model: story.model, start, units: units ?? null });
    Object.assign(facts, { units: run.trace.length, pieces: run.pieces.length, text: Buffer.concat([run.prompt, ...run.pieces]).toString("utf8") });
    say(`  run again on this machine, from the model's bytes on chain: ${num(run.trace.length)} units, ${num(run.pieces.length)} word pieces, ${run.done ? `ended because ${DONE[run.done] || run.done}` : "stopped where the chain is, since the story isn't finished"}`);
    mark(!model.wrong.length, `the model: its bytes hash to the fingerprint stored with it, ${model.stored}`);
    if (acct) {
      fs.writeFileSync(path.join(dir, "session.chain"), acct.data.subarray(SESSION_PREFIX));
      const s = compareSession(acct, run);
      Object.assign(facts, { sessionBytes: acct.data.length, cacheOrder: s.order || null });
      if (s.same) {
        mark(true, `the session account: all ${num(acct.data.length - SESSION_PREFIX)} bytes after its owner's address`);
        if (s.order === "kind") say("               (its cache is in the order the program used when it wrote its first story: all the layers' keys, then all their values, where a session today keeps each layer's together. No byte differs.)");
      } else {
        mark(false, `the session account: ${s.why}`);
        wrong.push(`the session account differs: ${s.why}`);
      }
      if (acct.data.subarray(0, SESSION_PREFIX).toString("hex") !== address(story.authority).toString("hex")) wrong.push("the session account's owner isn't the wallet that signed StartSession");
    } else {
      say("  (the session account has been closed, so there are no bytes of it left to compare)");
    }
    return { run, wrong, over };
  };

  say(`session  ${session}`);
  const txs = [await source.transaction(oldest)];
  // If the oldest transaction only made the account, the story starts further on. Anything
  // else it can say against a replay is said now, before the rest are read.
  let first: Story | null = null;
  try {
    first = storyOf(txs, session);
  } catch (e) {
    if (!(e instanceof CantReplay && e.none)) throw e;
  }
  let early = first ? await accounts(first) : null;
  if (quick) {
    if (!early || !early.run) throw new CantReplay(early && !early.later ? early.wrong.join("; ") : "--quick compares the accounts alone, which takes a finished story whose account is still open. Run it without --quick.");
    say("");
    say(`  (--quick: the other ${num(sigs.length - 1)} transactions weren't read, so the Steps weren't compared one by one)`);
    return { same: early.wrong.length === 0, wrong: early.wrong, facts };
  }

  say("");
  const left = sigs.length - 1;
  if (perSecond > 0 && left / perSecond > 45) say(`Reading the other ${num(left)} transactions, at the ${perSecond <= 1 ? "one" : perSecond} a second this endpoint allows: about ${Math.ceil(left / perSecond / 60)} minutes. (An RPC of your own with --url is faster, and --quick stops here.)`);
  for (const sig of sigs.slice(1)) {
    txs.push(await source.transaction(sig));
    progress(`reading transactions: ${txs.length} of ${sigs.length}`);
  }
  progress("");
  const story = storyOf(txs, session);
  const { steps } = story;
  const ok = txs.filter((t) => !t.failed);
  const slots = ok.map((t) => t.slot);
  const times = ok.map((t) => t.time).filter((time): time is number => Boolean(time));
  const totals: Totals = {
    failed: story.failed,
    steps: steps.length,
    idle: steps.filter((s) => s.units === 0).length,
    unitsOnChain: steps.reduce((a, s) => a + s.units, 0),
    piecesOnChain: steps.reduce((a, s) => a + s.tokens, 0),
    compute: ok.reduce((a, t) => a + t.compute, 0),
    computeMax: ok.reduce((a, t) => Math.max(a, t.compute), 0),
    fees: txs.reduce((a, t) => a + t.fee, 0),
    slots: [Math.min(...slots), Math.max(...slots)],
    blocks: new Set(slots).size,
    seconds: times.length ? Math.max(...times) - Math.min(...times) : null,
    began: times.length ? new Date(Math.min(...times) * 1000).toISOString() : null,
  };
  Object.assign(facts, totals);
  fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify(steps, null, 1));

  say("The transactions");
  const others = txs.length - story.failed - story.starts - steps.length - (story.closed ? 1 : 0);
  say(`  ${num(txs.length)} transactions: ${story.starts} StartSession, ${num(steps.length)} Step${story.closed ? ", 1 CloseSession" : ""}${others > 0 ? `, ${others} other` : ""}${story.failed ? `, ${story.failed} that failed and changed nothing` : ", none failed"}`);
  say(`  slots ${num(totals.slots[0])} to ${num(totals.slots[1])}, ${num(totals.blocks)} blocks${totals.seconds === null || totals.began === null ? "" : `, ${num(totals.seconds)} seconds from ${totals.began.replace("T", " ").replace(".000Z", " UTC")}`}`);
  say(`  ${num(totals.compute)} compute units in all, ${num(totals.computeMax)} in the biggest transaction`);
  say(`  ${num(totals.fees)} lamports in fees (${(totals.fees / 1e9).toFixed(9).replace(/0+$/, "")} SOL)`);

  // The run made from the first transaction stands unless the session was started again
  // later, the story isn't finished, or its account is closed. Then it is made now.
  const ended = steps[steps.length - 1]?.done ?? 0;
  if (!first || !early || !early.run || !sameStart(first, story)) {
    if (first && !sameStart(first, story)) say(`  the session was started ${story.starts} times: this is its last story, and what was compared above was its first`);
    say("");
    early = await accounts(story, ended ? null : totals.unitsOnChain);
    say("");
  }
  const wrong = [...early.wrong];
  const { run } = early;
  if (!run) return { same: false, wrong, facts };
  if (early.over !== null && early.over !== (ended !== 0)) wrong.push(`the session account says ${early.over ? "the story is over" : "the story isn't over"}, and the last Step the RPC returned says ${ended ? "it is" : "it isn't"}: transactions may be missing from this RPC's history`);

  const c = compareSteps(steps, run);
  mark(!c.differ.length, `every Step: ${num(steps.length - c.differ.length)} of ${num(steps.length)} wrote the word pieces and reached the position this machine does for the same units`);
  for (const d of c.differ.slice(0, 5)) {
    say(`               Step ${d.index + 1}, transaction ${d.signature}:`);
    for (const w of d.why) say(`                 ${w}`);
  }
  if (c.differ.length > 5) say(`               and ${num(c.differ.length - 5)} more`);
  const [firstDiffer] = c.differ;
  if (firstDiffer) wrong.push(`${num(c.differ.length)} of ${num(steps.length)} Steps differ, the first in transaction ${firstDiffer.signature}: ${firstDiffer.why[0]}`);

  const whole = c.units === run.trace.length && c.pieces === run.pieces.length;
  mark(whole, `the whole story: ${num(c.pieces)} of ${num(run.pieces.length)} word pieces, ${num(c.units)} of ${num(run.trace.length)} units`);
  if (!whole) wrong.push(`the transactions the RPC returned account for ${num(c.units)} of the ${num(run.trace.length)} units this story takes: some may be missing from its history`);
  return { same: wrong.length === 0, wrong, facts };
}

async function main(): Promise<number> {
  const name = arg("cluster", "devnet");
  const own = arg("url", null);
  const url = own || URLS[String(name)];
  if (typeof url !== "string") throw new CantReplay("--cluster is devnet, mainnet-beta or localnet (or give --url <rpc>)");
  const session = arg("session", name === "devnet" && !own ? FIRST_STORY : null);
  if (typeof session !== "string") throw new CantReplay("which story? Give --session <address>");
  const keep = arg("keep", null);
  if (keep === true) throw new CantReplay("--keep needs a folder");
  const dir = keep ? path.resolve(keep) : fs.mkdtempSync(path.join(os.tmpdir(), "neuron-replay-"));
  fs.mkdirSync(dir, { recursive: true });
  // Solana's public endpoints answer ten getTransaction calls every ten seconds.
  const rate = Number(arg("rate", own || name === "localnet" ? 20 : 1));
  if (!(rate > 0)) throw new CantReplay("--rate is requests a second, above 0");
  const tty = process.stderr.isTTY;
  console.log(session === FIRST_STORY ? "The model's first story on Solana's devnet" : `A story on ${own ? "the cluster at --url" : name}`);
  try {
    const r = await check({
      source: cluster(new Rpc(url, { rate })),
      session,
      dir,
      quick: arg("quick", false) === true,
      perSecond: rate,
      say: (line) => console.log(line),
      progress: (line) => tty && process.stderr.write(`\r\x1b[K${line}`),
    });
    if (r.facts.text) console.log(`\n${r.facts.text}`);
    console.log("");
    if (r.same) {
      const what = [r.facts.steps !== undefined && "every Step", "every word piece", r.facts.sessionBytes && "every byte of the session account"].filter((part) => typeof part === "string");
      console.log(`Same. The story on chain is the story this model writes: ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0]}.`);
    } else {
      console.log("DIFFERENT. What this machine gets is not what the chain recorded:");
      for (const w of r.wrong) console.log(`  - ${w}`);
    }
    if (keep) console.log(`\nKept in ${dir}: the model's bytes (model.nllm), the Steps as read (steps.json), the session account's bytes (session.chain) and the session this machine ended with (session.here, and session.here.by-kind in the first story's cache order).`);
    return r.same ? 0 : 1;
  } finally {
    if (!keep) fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (isCommand(import.meta.filename)) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      if (process.stderr.isTTY) process.stderr.write("\r\x1b[K");
      console.error(e instanceof CantReplay ? `Couldn't replay: ${e.message}` : e);
      process.exit(2);
    },
  );
}
