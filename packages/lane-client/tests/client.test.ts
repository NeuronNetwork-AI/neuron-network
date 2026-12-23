import test from "node:test";
import assert from "node:assert";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import type { AddressInfo } from "node:net";
import path from "node:path";
import bs58 from "bs58";
import WebSocket from "ws";
import { Keypair, Transaction } from "@solana/web3.js";
import { NeuronLane, Tokenizer, LaneError } from "../index.ts";
import type { LaneAnswer } from "../index.ts";
import { levelsAddress } from "../lane.ts";
import type { Level } from "../lane.ts";
import { found } from "../../../tests/shared/found.ts";

const MODEL = Keypair.generate().publicKey.toBase58();
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{60,100}$/;

function tokenizerFile() {
  const pieces = ["<unk>", "<s>", "</s>"];
  for (let i = 0; i < 256; i++) pieces.push(`<0x${i.toString(16).toUpperCase().padStart(2, "0")}>`);
  pieces.push(" ", "h", "e", "l", "o", "w", "r", "d", "hi", "ho");
  const parts: Buffer[] = [Buffer.alloc(4)];
  pieces.forEach((p, i) => {
    const b = Buffer.from(p);
    const head = Buffer.alloc(8);
    head.writeFloatLE(i, 0);
    head.writeInt32LE(b.length, 4);
    parts.push(head, b);
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lane-tok-")), "tokenizer.bin");
  fs.writeFileSync(file, Buffer.concat(parts));
  return { file, id: (p: string) => pieces.indexOf(p) };
}

async function listenWithSocketAfter(server: http.Server) {
  for (let tries = 0; tries < 20; tries++) {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const wss = port < 65535 ? new WebSocket.Server({ host: "127.0.0.1", port: port + 1 }) : null;
    if (wss && (await new Promise<boolean>((r) => wss.once("listening", () => r(true)).once("error", () => r(false))))) return { port, wss };
    await new Promise<unknown>((r) => server.close(r));
  }
  throw new Error("no free port with a free port after it");
}

type Told = { sendError?: string | null; answer?: string[]; level?: Level | null };
type Held = { tokens: number[]; waits: number; slot: number };
type Seen = { sent: (number | undefined)[][]; opens: { data: Buffer; keys: string[] }[] };

async function standIn({ sendError = null, answer = ["hi", "ho"], level = null }: Told = {}) {
  const tok = tokenizerFile();
  const answerIds = answer.map(tok.id);
  const seen: Seen = { sent: [], opens: [] };
  const sockets: WebSocket[] = [];
  let conversation: Held | null = null;
  let promptLen = 0;
  const event = (ws: WebSocket, value: object) => ws.send(JSON.stringify({ jsonrpc: "2.0", method: "laneNotification", params: { subscription: 5, result: { value } } }));
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { id, method, params } = JSON.parse(body);
      const ctx = { slot: 20 };
      let result: unknown = null;
      let error: object | null = null;
      if (method === "getLaneModels") {
        result = { context: ctx, value: { fromSlot: 0, live: [{ model: MODEL, readPrice: 10, writePrice: 20, vocab: 271, bos: 1, context: 64, liveSlot: 0 }], announced: [], authority: null } };
      } else if (method === "getLatestBlockhash") {
        result = { context: ctx, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1000 } };
      } else if (method === "sendTransaction") {
        if (sendError) error = { code: -32002, message: sendError };
        else {
          const tx = Transaction.from(Buffer.from(params[0], "base64"));
          seen.sent.push(tx.instructions.map((i) => i.data[0]));
          const open = tx.instructions.find((i) => i.data[0] === 0);
          if (open) seen.opens.push({ data: open.data, keys: open.keys.map((k) => k.pubkey.toBase58()) });
          const add = tx.instructions.find((i) => i.data[0] === 1);
          if (add) {
            promptLen = (conversation ? conversation.tokens.length : 0) + (add.data.length - 1) / 4;
            conversation = { tokens: new Array(promptLen).fill(1), waits: 0, slot: 10 + seen.sent.length };
            sockets.forEach((ws) => answerIds.forEach((t, index) => event(ws, { kind: "token", requestSlot: found(conversation).slot, index, token: t, onChain: false })));
          }
          result = bs58.encode(found(tx.signature));
          if (tx.instructions.some((i) => i.data[0] === 6)) conversation = null;
        }
      } else if (method === "getSignatureStatuses") {
        result = { context: ctx, value: params[0].map(() => ({ slot: conversation ? conversation.slot : 30, confirmations: null, err: null, confirmationStatus: "confirmed" })) };
      } else if (method === "getConversation") {
        if (!conversation) result = { context: ctx, value: null };
        else {
          conversation.waits++;
          const done = conversation.waits > 2;
          if (done && conversation.tokens.length === promptLen) conversation.tokens = [...conversation.tokens, ...answerIds];
          result = {
            context: ctx,
            value: { capacity: 64, tokens: conversation.tokens, status: done ? "idle" : "waiting", request: done ? null : { slot: conversation.slot }, lastAnswerSlot: done ? conversation.slot + 3 : 0, lastEnded: "turn", balance: 777, lamports: 2_000_000 },
          };
        }
      } else if (method === "getBalance") result = { context: ctx, value: 1_000_000_000 };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(error ? { jsonrpc: "2.0", id, error } : { jsonrpc: "2.0", id, result }));
    });
  });
  const { port, wss } = await listenWithSocketAfter(server);
  wss.on("connection", (ws) => {
    sockets.push(ws);
    ws.on("message", (m) => {
      const { id, method } = JSON.parse(String(m));
      if (method === "laneSubscribe") ws.send(JSON.stringify({ jsonrpc: "2.0", id, result: 5 }));
    });
  });
  const lane = new NeuronLane({ rpc: `http://127.0.0.1:${port}`, wallet: Keypair.generate(), tokenizer: Tokenizer.fromFile(tok.file), level });
  return {
    lane,
    seen,
    async stop() {
      lane.close();
      sockets.forEach((s) => s.terminate());
      await new Promise<unknown>((r) => wss.close(r));
      server.closeAllConnections();
      await new Promise<unknown>((r) => server.close(r));
    },
  };
}

test("the chain's models are listed with their address, prices and context", async () => {
  const c = await standIn();
  try {
    const models = await c.lane.models();
    assert.deepStrictEqual(models, [{ address: MODEL, readPrice: 10, writePrice: 20, context: 64, vocab: 271, bos: 1, liveSlot: 0 }]);
  } finally {
    await c.stop();
  }
});

test("a question is answered: the words stream, then the whole answer comes with its conversation and block", async () => {
  const c = await standIn();
  try {
    const conversation = await c.lane.open(MODEL);
    const streamed: string[] = [];
    const answer = await conversation.ask("hello world", { maxNew: 8, onText: (t) => streamed.push(t) });
    assert.strictEqual(answer.text, "hiho");
    assert.strictEqual(streamed.join(""), "hiho");
    assert.ok(streamed.length >= 1);
    assert.strictEqual(answer.conversation, conversation.address);
    assert.match(found(answer.conversation), /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    assert.strictEqual(answer.slot, 14);
    assert.match(found(answer.askSignature), SIGNATURE);
    assert.strictEqual((answer as LaneAnswer & { signature?: string }).signature, undefined);
    assert.strictEqual(answer.ended, "turn");
    assert.deepStrictEqual(c.seen.sent[0], [0, 1, 2]);
    await conversation.ask("hello", { maxNew: 8 });
    assert.deepStrictEqual(c.seen.sent[1], [1, 2]);
  } finally {
    await c.stop();
  }
});

test("ending a conversation closes it and says what came back", async () => {
  const c = await standIn();
  try {
    const conversation = await c.lane.open(MODEL);
    await conversation.ask("hello", { maxNew: 4 });
    const ended = await conversation.end();
    assert.strictEqual(ended.returnedLamports, 2_000_000);
    assert.match(found(ended.signature), SIGNATURE);
    assert.deepStrictEqual(c.seen.sent.at(-1), [6]);
  } finally {
    await c.stop();
  }
});

test("a model the chain doesn't have is named in words", async () => {
  const c = await standIn();
  try {
    const other = Keypair.generate().publicKey.toBase58();
    await assert.rejects(c.lane.open(other), (e) => e instanceof LaneError && e.code === "no-such-model" && e.message.includes(other) && /not one of this chain's models/.test(e.message));
  } finally {
    await c.stop();
  }
});

test("a question longer than the model holds is refused before anything is sent", async () => {
  const c = await standIn();
  try {
    const conversation = await c.lane.open(MODEL);
    await assert.rejects(conversation.ask("hello ".repeat(200), { maxNew: 4 }), (e: LaneError) => e.code === "question-too-long" && /holds 64 words/.test(e.message));
    assert.strictEqual(c.seen.sent.length, 0);
  } finally {
    await c.stop();
  }
});

test("a question that fits, with an answer asked for that does not, is refused before anything is sent", async () => {
  const c = await standIn();
  try {
    const conversation = await c.lane.open(MODEL);
    await assert.rejects(conversation.ask("hello", { maxNew: 60 }), (e: LaneError) => e.code === "question-too-long" && /up to 60 words/.test(e.message) && /holds 64 words/.test(e.message));
    assert.strictEqual(c.seen.sent.length, 0);
    const answer = await conversation.ask("hello", { maxNew: 40 });
    assert.strictEqual(answer.text, "hiho");
  } finally {
    await c.stop();
  }
});

test("a wallet without funds is told so", async () => {
  const c = await standIn({ sendError: "Transaction simulation failed: Attempt to debit an account but found no record of a prior credit." });
  try {
    const conversation = await c.lane.open(MODEL);
    await assert.rejects(conversation.ask("hello", { maxNew: 4 }), (e: LaneError) => e.code === "not-enough-funds" && /has not enough SOL/.test(e.message));
  } finally {
    await c.stop();
  }
});

test("a chain that does not answer is named in words", async () => {
  const lane = new NeuronLane({ rpc: "http://127.0.0.1:1", wallet: Keypair.generate() });
  try {
    await assert.rejects(lane.models(), (e: LaneError) => e.code === "chain-unreachable" && /http:\/\/127\.0\.0\.1:1/.test(e.message));
  } finally {
    lane.close();
  }
});

test("an app's level goes on every conversation it opens, with the chain's levels account", async () => {
  for (const level of [0, 1] as const) {
    const c = await standIn({ level });
    try {
      for (const n of [1, 2]) {
        const conversation = await c.lane.open(MODEL);
        await conversation.ask("hello", { maxNew: 4 });
        const open = found(c.seen.opens.at(-1));
        assert.strictEqual(open.data.length, 1 + 36 + 1, `open ${n}`);
        assert.strictEqual(open.data.at(-1), level);
        assert.strictEqual(open.keys.length, 5);
        assert.strictEqual(open.keys[4], levelsAddress().toBase58());
      }
      assert.strictEqual(c.seen.opens.length, 2);
    } finally {
      await c.stop();
    }
  }
});

test("an app with no level opens as before: no level byte and no levels account", async () => {
  const c = await standIn();
  try {
    const conversation = await c.lane.open(MODEL);
    await conversation.ask("hello", { maxNew: 4 });
    assert.strictEqual(found(c.seen.opens[0]).data.length, 1 + 36);
    assert.strictEqual(found(c.seen.opens[0]).keys.length, 4);
  } finally {
    await c.stop();
  }
});

test("a level that is not 0 or 1 is refused when the app starts, and a chain that has no levels yet is explained", async () => {
  for (const level of [2, -1, "1", 0.5]) assert.throws(() => new NeuronLane({ rpc: "http://127.0.0.1:1", wallet: Keypair.generate(), level: level as Level }), (e: unknown) => e instanceof LaneError && /level is 0 or 1/.test(e.message), String(level));
  const early = "Transaction simulation failed: Error processing Instruction 0: custom program error: 0x0 Logs: [Program log: Model lane: wrong length for this instruction (this chain doesn't take a level in Open yet)]";
  const c = await standIn({ level: 1, sendError: early });
  try {
    const conversation = await c.lane.open(MODEL);
    await assert.rejects(conversation.ask("hello", { maxNew: 4 }), (e) => e instanceof LaneError && e.code === "level-not-yet" && /does not take a level yet/.test(e.message));
  } finally {
    await c.stop();
  }
  const other = await standIn({ level: 1, sendError: "Transaction simulation failed: Error processing Instruction 0: custom program error: 0x15" });
  try {
    const conversation = await other.lane.open(MODEL);
    await assert.rejects(conversation.ask("hello", { maxNew: 4 }), (e) => e instanceof LaneError && e.code === "refused");
  } finally {
    await other.stop();
  }
});
