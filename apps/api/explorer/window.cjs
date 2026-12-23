"use strict";

const { clientOf } = require("../http/index.cjs");
const { Reads } = require("./reads.cjs");

// The public explorer reads the characters' chain through this. Only lookups pass; anything
// that would write (sendTransaction, requestAirdrop) or scan the whole chain
// (getProgramAccounts) is refused with "method not found", which the explorer handles. On a chain
// with the model lane one kind of transaction is sent on: the notice, signed by the key that adds
// models, that a model is coming (models.cjs).
const READ_METHODS = new Set([
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks",
  "getBlocksWithLimit", "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth",
  "getMultipleAccounts", "getSignatureStatuses", "getSignaturesForAddress", "getSlot",
  "getTransaction", "getTransactionCount", "getVersion",
  // The model lane's conversations, decoded (a chain without the lane answers with an error), and
  // its models, which `neuron-node write` asks for before it gets them.
  "getConversation", "getLaneModels",
  // What `neuron-node check-answer` reads to check one answer (docs/checking-answers.md).
  "getAnswerProof", "getBlockHeaders",
]);
const RPC_MAX_BODY = 64 * 1024;
const RPC_MAX_BATCH = 25;
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function proxyRpc(req, res, { reads, allowed, notices, tellSource }) {
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > RPC_MAX_BODY) return send(413, rpcError(null, -32600, "Request too large"));
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(400, rpcError(null, -32700, "Parse error")); }
  const batch = Array.isArray(body);
  const calls = batch ? body : [body];
  if (!calls.length || calls.length > RPC_MAX_BATCH) return send(400, rpcError(null, -32600, `Send 1 to ${RPC_MAX_BATCH} calls at a time`));
  const source = req.headers["x-real-ip"] ? "x-real-ip" : req.headers["x-forwarded-for"] ? "x-forwarded-for" : "socket";
  const client = clientOf(req);
  tellSource(source);
  const passes = (c) => Boolean(c) && typeof c === "object" && (READ_METHODS.has(c.method) || (notices !== null && notices.methods.has(c.method)));
  // A signature is checked for it, so it uses more of the allowance and comes by itself.
  if (notices && !batch && body && body.method === "sendTransaction") {
    if (!allowed(client, 10)) return send(429, rpcError(body.id, 429, "Too many requests; try again in a few seconds"));
    const answer = await notices.send(body.params).catch(() => ({ error: { code: -32000, message: "The chain isn't answering right now" } }));
    return send(200, { jsonrpc: "2.0", id: body.id ?? null, ...answer });
  }
  const pass = calls.filter(passes).map((c) => [c.method, c.params]);
  // What the window already holds costs the chain nothing, so it uses less of the allowance.
  if (!allowed(client, calls.length - pass.length + reads.cost(pass))) return send(429, rpcError(null, 429, "Too many requests; try again in a few seconds"));
  let answers = [];
  if (pass.length) {
    try {
      answers = await reads.answer(pass);
    } catch {
      return send(502, rpcError(null, -32000, "The chain isn't answering right now"));
    }
  }
  // A result is kept as the JSON it is sent as (reads.cjs), so it goes out as it is.
  let next = 0;
  const out = calls.map((c) => {
    if (!passes(c)) return JSON.stringify(rpcError(c && c.id, -32601, "Method not found: this endpoint is read-only"));
    const a = answers[next++];
    const id = JSON.stringify(c.id ?? null);
    return a.error ? `{"jsonrpc":"2.0","id":${id},"error":${JSON.stringify(a.error)}}` : `{"jsonrpc":"2.0","id":${id},"result":${a.json}}`;
  });
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(batch ? `[${out.join(",")}]` : out[0]);
}

/** The chain's answers for the window, remembered (reads.cjs) and, for the explorer's overview,
 *  read ahead of time. */
function readsOf(rpc) {
  const ask = async (calls) => {
    const r = await fetch(rpc.url(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calls), signal: AbortSignal.timeout(10_000) });
    const got = await r.json();
    const byId = new Map((Array.isArray(got) ? got : [got]).map((a) => [a.id, a]));
    return calls.map((c) => byId.get(c.id));
  };
  return new Reads({ ask, node: rpc.node, info: rpc.info }).start();
}

module.exports = { proxyRpc, readsOf };
