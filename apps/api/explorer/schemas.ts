import { z } from "zod";
import { ServerFailed } from "../contract/index.ts";
import { MAX_CALLS } from "./lookup.ts";

const Id = z.unknown().meta({ description: "The call's own id, given back as it came, or null" });

const RpcCall = z
  .object({
    jsonrpc: z.string().optional(),
    id: Id.optional(),
    method: z.string().meta({ description: "A lookup, such as getAccountInfo, getBlock or getTransaction. Anything else is answered with the error -32601" }),
    params: z.unknown().optional().meta({ description: "What the lookup takes, as Solana's JSON-RPC names it" }),
  })
  .meta({ title: "One call" });

export const RpcPosted = z.union([RpcCall, z.array(RpcCall).min(1).max(MAX_CALLS).meta({ title: "Up to 25 calls" })]);

const RpcResult = z.strictObject({ jsonrpc: z.literal("2.0"), id: Id, result: z.unknown().meta({ description: "The node's answer, as it gave it" }) }).meta({ title: "The node's answer" });

const RpcError = z
  .strictObject({
    jsonrpc: z.literal("2.0"),
    id: Id,
    error: z.strictObject({ code: z.number(), message: z.string(), data: z.unknown().optional() }).meta({ description: "The node's own error, -32601 for a call that isn't a lookup, or -32603 when the node left the call out" }),
  })
  .meta({ title: "Why a call has no result" });

const OneAnswer = z.union([RpcResult, RpcError]);

const refusalOf = <const Code extends number>(codes: readonly [Code, ...Code[]]) =>
  z.strictObject({ jsonrpc: z.literal("2.0"), id: Id, error: z.strictObject({ code: z.literal(codes), message: z.string() }) });

export const RpcAnswers = {
  200: z.union([OneAnswer, z.array(OneAnswer).meta({ title: "An answer for each call, in the calls' order" })]),
  400: refusalOf([-32700, -32600]),
  413: refusalOf([-32600]),
  429: refusalOf([429]),
  500: ServerFailed,
  502: refusalOf([-32000]),
};

const Address = z.string().meta({ description: "An account's address on this chain" });
const Log = z.strictObject({ bytes: z.number(), head: z.string().nullable().meta({ description: "The hash of the last entry" }) }).nullable();
const Range = z.tuple([z.number(), z.number()]);

const Character = z.strictObject({
  id: z.string(),
  name: z.string(),
  handle: z.string(),
  session: Address.nullable().meta({ description: "The session the character speaks in, or null before there is one" }),
  signer: Address.nullable().optional(),
  lines: z.number().meta({ description: "Lines said since the server started" }),
  linesOnChain: z.number(),
});

const Line = z.strictObject({
  n: z.number(),
  who: z.string(),
  name: z.string(),
  line: z.string(),
  tokens: z.number(),
  stepTxs: z.number(),
  slots: Range.meta({ description: "The first and last block that wrote the line" }),
  answerSlot: z.number().optional().meta({ description: "The block the line is in, where readers' models can be added" }),
  session: Address,
  promptTx: z.string().nullable(),
  ask: z.strictObject({ id: z.string(), by: z.string(), text: z.string() }).optional().meta({ description: "The reader's question it answers" }),
});

const Pages = z.strictObject({
  program: z.string(),
  record: z.string(),
  id: z.number(),
  posted: z.number(),
  last: z.strictObject({ page: z.number(), entries: Range, turns: Range, lines: z.number(), bytes: z.number(), at: z.string() }).nullable(),
  problem: z.string().nullable(),
});

export const ChainInfo = z
  .strictObject({
    chain: z.number().meta({ description: "Which chain this is, counted from 1" }),
    genesis: z.strictObject({ blockhash: z.string(), stateRoot: z.string(), time: z.number() }).optional(),
    settlement: z.strictObject({ chainId: z.number(), everyBlocks: z.number() }).nullable().optional(),
    program: Address,
    model: Address,
    modelName: z.string(),
    parts: z.array(Address).meta({ description: "The accounts that hold the rest of a big model" }),
    sha256: z.string().meta({ description: "The model's fingerprint" }),
    session: Address.nullable().optional().meta({ description: "The story's session or conversation, or null before its first line" }),
    lane: z.literal(true).optional().meta({ description: "There where models can be added to the chain" }),
    cacheParts: z.array(Address).optional(),
    now: z.strictObject({ n: z.number(), who: z.string(), kind: z.string() }).nullable().optional().meta({ description: "The line being written" }),
    turnsOnChain: z.number(),
    cast: z.array(Character),
    keys: z.strictObject({ program: Address, scheme: z.literal("ML-DSA-44"), from: z.number(), story: Address, steps: Address }).nullable().optional(),
    asks: z.strictObject({ max: z.number(), waiting: z.number() }).nullable().optional(),
    record: Log.optional().meta({ description: "The story's record" }),
    pages: Pages.nullable().optional().meta({ description: "The story's pages on Solana" }),
    picks: z.strictObject({ size: z.number(), sheets: z.number(), picks: z.number(), wallets: z.number(), record: Log }).nullable().optional(),
    guests: z.strictObject({ profiles: z.number(), waiting: z.number(), staying: z.number(), sent: z.number(), pictures: z.boolean(), record: Log }).nullable().optional(),
    operators: z.strictObject({ operators: z.number(), active: z.number(), reports: z.number(), record: Log }).nullable().optional(),
    turns: z.array(Line).meta({ description: "The latest lines, newest first" }),
  })
  .meta({ title: "What runs here" });

export type ChainInfo = z.infer<typeof ChainInfo>;
