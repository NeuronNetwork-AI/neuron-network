// Answers written on operators' machines, through the driver (server.cjs with --lane and
// LANE_OPERATORS; apps/terminal/deploy/README.md, "Answers written on other machines").
//
// The driver's node can give requests on the model lane to other machines, which write the answers
// on their own cards with `neuron-node write` and send them back (docs/outside-cards.md). Such a
// machine reaches the node through the driver:
//
//   - LANE_OPERATORS lists the keys that get work (operatorKeys), and the node is started with
//     them (chain.cjs). The node does the checking: it reads a call only from a listed key, takes
//     it only when that key signed it, and reads every answer again itself before a block holds
//     it (apps/chain/node/src/outside.rs).
//   - The machine's calls, the routes under /sync/work, are passed on as they are
//     (passWork). Anybody can send one, so none is longer than the node would read. A machine that
//     isn't listed asks to join with /sync/work/join, signed by its own key: the node keeps the
//     request, and one address may only send a few an hour (joinLimit).
//
// What the machine downloads first, the chain's genesis files and its models, it gets from /sync
// as an operator's node does, and the list of models from /rpc.
"use strict";

const { PublicKey } = require("@solana/web3.js");
const { pass, refuse, sendJson } = require("../http/index.cjs");

const WORK = /^\/sync\/work\/(take|words|answers|checked|invite|join|requests|link|unblock)$/;
// The most the node reads of each call (outside.rs, MAX_TAKE_BYTES and MAX_WORK_BYTES).
const CALL_MAX = { take: 64 * 1024, words: 4 * 1024 * 1024, answers: 4 * 1024 * 1024, checked: 4 * 1024 * 1024, invite: 64 * 1024, join: 1024, requests: 1024, link: 2048, unblock: 64 * 1024 };

/** The keys LANE_OPERATORS lists: addresses, as `neuron-node write` prints its own, with commas or
 *  spaces between them. */
function operatorKeys(text) {
  const keys = new Set();
  for (const word of String(text || "").split(/[\s,]+/).filter(Boolean)) {
    try {
      keys.add(new PublicKey(word).toBase58());
    } catch {
      throw new Error(`LANE_OPERATORS lists operators' keys, and ${JSON.stringify(word)} isn't a key`);
    }
  }
  return [...keys];
}

/** How often one address may ask to join, and for how many addresses the count is kept. The node
 *  limits how many requests it keeps and sees only the driver's address, so the address a request
 *  comes from is counted here. `open` asks whether an address may send one and uses none of the
 *  allowance: `count` does, and is called for a request the node took, which only a call its key
 *  signed is. When the addresses kept are `most`, the oldest is dropped to make room. Counting is
 *  in memory: a restart starts it again. */
function joinLimit({ perAddress = 5, windowMs = 60 * 60 * 1000, most = 10_000 } = {}) {
  const seen = new Map();
  const live = (address, now) => {
    const entry = seen.get(address);
    if (entry && now - entry.since >= windowMs) seen.delete(address);
    return seen.get(address);
  };
  return {
    open(address, now = Date.now()) {
      const entry = live(address, now);
      return !entry || entry.count < perAddress;
    },
    count(address, now = Date.now()) {
      const entry = live(address, now);
      if (entry) {
        entry.count += 1;
        return;
      }
      for (const [a, e] of seen) if (now - e.since >= windowMs) seen.delete(a);
      while (seen.size >= most) seen.delete(seen.keys().next().value);
      seen.set(address, { since: now, count: 1 });
    },
  };
}

/** Passes a call to one of the routes under /sync/work on to the node at `nodeUrl` as it is, and
 *  the node's answer back. `answered` is told the status of that answer, when there is one. The node holds a call for work open until there is some, 20 seconds at
 *  most. */
function passWork(req, res, nodeUrl, answered) {
  const [url] = (req.url || "").split("?");
  const route = WORK.exec(url);
  if (!route || req.method !== "POST") return refuse(req, res, 404, "none", "There is no such call.");
  const max = CALL_MAX[route[1]];
  const length = Number(req.headers["content-length"] ?? NaN);
  if (!(length >= 1 && length <= max)) return refuse(req, res, 413, "size", `A call is 1 to ${max} bytes, and says how long it is.`);
  const headers = { "Content-Length": length };
  for (const h of ["x-neuron-key", "x-neuron-signature"]) if (req.headers[h]) headers[h] = req.headers[h];
  pass(req, res, new URL(url, nodeUrl), headers, answered);
}

// The calls a private question travels on (apps/terminal/private).
const PRIVATE_ROUTES = new Set(["take", "words", "answers"]);

/** As passWork, for a call that `privately` may answer instead of the node: the call is read
 *  whole, `privately({ route, key, signature, body })` is asked about it, and what it gives back
 *  ({ status, body }) is the answer. When it gives back null, the call goes on to the node as it
 *  came. `answered` is told the status either way. */
async function passWorkPrivately(req, res, nodeUrl, privately, answered = () => {}) {
  const [url] = (req.url || "").split("?");
  const route = WORK.exec(url);
  if (!route || req.method !== "POST" || !PRIVATE_ROUTES.has(route[1])) return passWork(req, res, nodeUrl, answered);
  const max = CALL_MAX[route[1]];
  const tooLong = () => refuse(req, res, 413, "size", `A call is 1 to ${max} bytes, and says how long it is.`);
  const length = Number(req.headers["content-length"] ?? NaN);
  if (!(length >= 1 && length <= max)) return tooLong();
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > length) return tooLong();
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const said = await privately({ route: route[1], key: req.headers["x-neuron-key"], signature: req.headers["x-neuron-signature"], body: body.toString("utf8") });
  if (!said) {
    const headers = { "Content-Length": body.length };
    for (const h of ["x-neuron-key", "x-neuron-signature"]) if (req.headers[h]) headers[h] = req.headers[h];
    return pass(req, res, new URL(url, nodeUrl), headers, answered, body);
  }
  answered(said.status);
  if (said.body === null) return res.writeHead(said.status, { "Cache-Control": "no-store" }).end();
  return sendJson(res, said.status, said.body);
}

module.exports = { operatorKeys, passWork, passWorkPrivately, joinLimit, WORK };
