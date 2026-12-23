import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { Reads } from "./reads.ts";
import type { Call, ChainInfo, NodeAnswer, NodeCall, ReadAnswer } from "./reads.ts";

const READ_METHODS = new Set([
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks",
  "getBlocksWithLimit", "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth",
  "getMultipleAccounts", "getSignatureStatuses", "getSignaturesForAddress", "getSlot",
  "getTransaction", "getTransactionCount", "getVersion",
  "getConversation", "getLaneModels",
  "getAnswerProof", "getBlockHeaders",
]);
const RPC_MAX_BODY = 64 * 1024;
const RPC_MAX_BATCH = 25;
const NODE_WAIT_MS = 10_000;
const TOO_MANY = "Too many requests; try again in a few seconds";
const NOT_ANSWERING = "The chain isn't answering right now";

type Posted = { id?: unknown; method?: unknown; params?: unknown } | null | undefined;
type Lookup = { id?: unknown; method: string; params?: unknown };

export type Notices = { methods: ReadonlySet<string>; send: (params: unknown) => Promise<object> };
export type WatchedChain = { url: () => string; node: () => unknown; info: () => ChainInfo };
export type WindowParts = { reads: Reads; allowed: Allowed; notices: Notices | null; tellSource: (source: string) => void };

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function proxyRpc(req: IncomingMessage, res: ServerResponse, { reads, allowed, notices, tellSource }: WindowParts): Promise<void> {
  const send = (status: number, body: object): void => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > RPC_MAX_BODY) return send(413, rpcError(null, -32600, "Request too large"));
    chunks.push(chunk);
  }
  let body: Posted | Posted[];
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return send(400, rpcError(null, -32700, "Parse error"));
  }
  const calls = Array.isArray(body) ? body : [body];
  if (!calls.length || calls.length > RPC_MAX_BATCH) return send(400, rpcError(null, -32600, `Send 1 to ${RPC_MAX_BATCH} calls at a time`));
  const source = req.headers["x-real-ip"] ? "x-real-ip" : req.headers["x-forwarded-for"] ? "x-forwarded-for" : "socket";
  const client = clientOf(req);
  tellSource(source);
  const passes = (c: Posted): c is Lookup => typeof c === "object" && c !== null && typeof c.method === "string" && (READ_METHODS.has(c.method) || (notices !== null && notices.methods.has(c.method)));
  if (notices && !Array.isArray(body) && body && body.method === "sendTransaction") {
    if (!allowed(client, 10)) return send(429, rpcError(body.id, 429, TOO_MANY));
    const answer = await notices.send(body.params).catch(() => ({ error: { code: -32000, message: NOT_ANSWERING } }));
    return send(200, { jsonrpc: "2.0", id: body.id ?? null, ...answer });
  }
  const pass = calls.filter(passes).map((c): Call => [c.method, c.params]);
  if (!allowed(client, calls.length - pass.length + reads.cost(pass))) return send(429, rpcError(null, 429, TOO_MANY));
  let answers: ReadAnswer[] = [];
  if (pass.length) {
    try {
      answers = await reads.answer(pass);
    } catch {
      return send(502, rpcError(null, -32000, NOT_ANSWERING));
    }
  }
  let next = 0;
  const out = calls.map((c) => {
    const answer = passes(c) ? answers[next++] : undefined;
    if (!answer) return JSON.stringify(rpcError(c?.id, -32601, "Method not found: this endpoint is read-only"));
    const id = JSON.stringify(c?.id ?? null);
    return "error" in answer ? `{"jsonrpc":"2.0","id":${id},"error":${JSON.stringify(answer.error)}}` : `{"jsonrpc":"2.0","id":${id},"result":${answer.json}}`;
  });
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(Array.isArray(body) ? `[${out.join(",")}]` : out[0]);
}

export function readsOf(chain: WatchedChain): Reads {
  const ask = async (calls: NodeCall[]): Promise<(NodeAnswer | undefined)[]> => {
    const r = await fetch(chain.url(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calls), signal: AbortSignal.timeout(NODE_WAIT_MS) });
    const got = (await r.json()) as NodeAnswer | NodeAnswer[];
    const byId = new Map((Array.isArray(got) ? got : [got]).map((a) => [a.id, a]));
    return calls.map((c) => byId.get(c.id));
  };
  return new Reads({ ask, node: chain.node, info: chain.info }).start();
}
