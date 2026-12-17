// Adding models to the driver's chain from outside the machine it runs on (terminal.cjs, --lane;
// deploy/terminal/README.md, "Adding a model").
//
// The driver's node takes nothing from the public: /rpc is lookups only. The one exception is here:
//
//   - A transaction that announces a model, or takes an announcement back, signed by the key the
//     lane's rules name, is passed on (isNotice, sendNotice). `neuron-node model announce` sends it.
//   - The announced model's file is passed on piece by piece (passUpload) to the node, which checks
//     that the same key signed each piece before it reads any (rollup/node/src/upload.rs).
//     `neuron-node model upload` sends it.
//   - That key pays the fee and the record's rent itself, so the story's payer keeps a little SOL
//     on it (fundAuthority).
//
// So the key that adds models never has to be on the server.
"use strict";

const http = require("http");
const { PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { PROGRAM_ID } = require("./lane.cjs");

const RULES = PublicKey.findProgramAddressSync([Buffer.from("rules")], PROGRAM_ID)[0];
// The lane program's instructions (rollup/sequencer/src/lane.rs): the tag, and the data's length.
const ANNOUNCE = { tag: 7, length: 65, accounts: 4 };
const RETRACT = { tag: 8, length: 1, accounts: 3 };
// What the node is asked besides /rpc's lookups to sign and send one.
const NOTICE_METHODS = new Set(["getLatestBlockhash", "isBlockhashValid"]);

const UPLOAD = /^\/sync\/upload\/[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// A piece (upload.rs, MAX_PIECE).
const PIECE_MAX = 8 * 1024 * 1024;

/** The lane's rules as the chain has them now ({ expirySlots, maxPositions, authority }, null
 *  without the lane). `authority`: the key that adds models, or null when there is none. */
async function readRules(connection) {
  const account = await connection.getAccountInfo(RULES, "processed");
  const d = account && account.data;
  if (!d || !account.owner.equals(PROGRAM_ID) || d.length < 32 || d.subarray(0, 4).toString() !== "NLRU") return null;
  const named = d.length >= 64 && d.subarray(32, 64).some((b) => b !== 0);
  return { expirySlots: Number(d.readBigUInt64LE(8)), maxPositions: Number(d.readBigUInt64LE(16)), authority: named ? new PublicKey(d.subarray(32, 64)) : null };
}

/** Whether `wire` (a transaction's bytes) is signed by `authority` alone and does one thing:
 *  announces a model on the lane, or takes an announcement back. */
function isNotice(wire, authority) {
  let tx;
  try {
    tx = Transaction.from(wire);
    if (!authority || tx.signatures.length !== 1 || tx.instructions.length !== 1 || !tx.signatures[0].publicKey.equals(authority)) return false;
    const [ix] = tx.instructions;
    const does = [ANNOUNCE, RETRACT].some((i) => ix.data[0] === i.tag && ix.data.length === i.length && ix.keys.length === i.accounts);
    return ix.programId.equals(PROGRAM_ID) && does && tx.verifySignatures();
  } catch {
    return false;
  }
}

/** Passes `params` of a sendTransaction on to the node if it is a notice from the lane's authority.
 *  Returns the JSON-RPC answer's `{ result }` or `{ error }`. */
async function sendNotice(connection, params) {
  const refused = { error: { code: -32601, message: "Method not found: this endpoint is read-only" } };
  const [text, options] = Array.isArray(params) ? params : [];
  // Base64, as both the node's own command and web3.js send one. A notice is some 400 bytes.
  if (typeof text !== "string" || text.length > 1800 || !options || options.encoding !== "base64") return refused;
  const wire = Buffer.from(text, "base64");
  const rules = await readRules(connection);
  if (!rules || !isNotice(wire, rules.authority)) return refused;
  const r = await fetch(connection.rpcEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [wire.toString("base64"), { encoding: "base64", preflightCommitment: "processed" }] }),
    signal: AbortSignal.timeout(10_000),
  });
  const { result, error } = await r.json();
  return error ? { error } : { result };
}

/** Sees to it that the key that adds models can pay for it (a fee of 5,000 lamports and 0.0018 SOL
 *  of rent each): tops it up from `llm`'s payer when it runs low. Returns the lamports moved. */
async function fundAuthority(llm, authority, { min = 0.1 * LAMPORTS_PER_SOL, topUp = LAMPORTS_PER_SOL } = {}) {
  if (!authority || authority.equals(llm.payer.publicKey)) return 0;
  if ((await llm.connection.getBalance(authority, "processed")) >= min) return 0;
  const ix = SystemProgram.transfer({ fromPubkey: llm.payer.publicKey, toPubkey: authority, lamports: topUp });
  await llm.sendAll([() => [[ix]]], "fund the key that adds models", { resendMs: 30_000 });
  return topUp;
}

/** Passes a request under /sync/upload/ (GET: how far the file is; POST: the next piece) on to the
 *  node at `nodeUrl` as it is, and its answer back. */
function passUpload(req, res, nodeUrl) {
  const fail = (status, error, message) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error, message }));
    req.resume();
  };
  const [url, query = ""] = (req.url || "").split("?");
  if (!UPLOAD.test(url)) return fail(404, "none", "There is no such model to send.");
  const at = new URLSearchParams(query).get("at") || "";
  const length = Number(req.headers["content-length"] ?? NaN);
  const headers = {};
  if (req.method === "POST") {
    if (!/^\d{1,15}$/.test(at)) return fail(400, "query", "Say where the piece goes: ?at=<offset>.");
    if (!(length >= 1 && length <= PIECE_MAX)) return fail(413, "size", `A piece is 1 to ${PIECE_MAX} bytes, and says how long it is.`);
    headers["Content-Length"] = length;
    for (const h of ["x-neuron-sha256", "x-neuron-signature"]) if (req.headers[h]) headers[h] = req.headers[h];
  }
  const up = http.request(new URL(url + (req.method === "POST" ? `?at=${at}` : ""), nodeUrl), { method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode, { "Content-Type": r.headers["content-type"] || "application/json", "Cache-Control": "no-store" });
    r.pipe(res);
    // The node can answer before it has read the piece (it turned it down): let the rest go by.
    req.unpipe(up);
    req.resume();
  });
  up.on("error", () => fail(502, "down", "The chain isn't answering right now"));
  res.on("close", () => up.destroy());
  if (req.method === "POST") req.pipe(up);
  else up.end();
}

module.exports = { readRules, isNotice, sendNotice, fundAuthority, passUpload, NOTICE_METHODS, UPLOAD, RULES };
