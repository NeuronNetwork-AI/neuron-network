"use strict";

const http = require("http");
const { sendJson, clientOf } = require("../http/index.cjs");

// What an operator downloads: /sync and the routes under it are passed on to the node as they
// are asked (apps/chain/node/src/sync.rs has what each one gives), and nothing else is: the chain's
// files, a model's card check answers (/sync/check/<model>), snapshots and blocks. A request
// for blocks counts as one call against the same allowance as /rpc. The big ones (a model, a
// snapshot) count as twenty, and only SYNC_BIG_AT_ONCE of them run at a time.
const SYNC_PATH = /^\/sync(?:\/genesis\.json|\/file\/(?:programs|models)\/[A-Za-z0-9._-]{1,128}|\/check\/[1-9A-HJ-NP-Za-km-z]{32,44}|\/snapshot\/\d{1,20}|\/blocks)?$/;
const SYNC_BIG = /^\/sync\/(?:file|snapshot)\//;
const SYNC_BIG_AT_ONCE = 4;
let syncBig = 0;
function proxySync(req, res, { nodeUrl, allowed }) {
  const [url, query = ""] = (req.url || "").split("?");
  if (!SYNC_PATH.test(url)) return sendJson(res, 404, { error: "none", message: "There is nothing here to follow." });
  const big = SYNC_BIG.test(url);
  if (!allowed(clientOf(req), big ? 20 : 1)) return sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
  if (big && syncBig >= SYNC_BIG_AT_ONCE) return sendJson(res, 429, { error: "busy", message: "Others are downloading right now; try again in a minute" });
  // Only the three numbers a request for blocks takes are passed on.
  const asked = new URLSearchParams(query);
  const passed = new URLSearchParams();
  if (url === "/sync/blocks") for (const k of ["after", "limit", "wait"]) if (/^\d{1,20}$/.test(asked.get(k) || "")) passed.set(k, asked.get(k));
  const target = new URL(url + (passed.size ? `?${passed}` : ""), nodeUrl());
  if (big) syncBig += 1;
  let open = true;
  const done = () => {
    if (open && big) syncBig -= 1;
    open = false;
  };
  const up = http.request(target, { method: "GET", headers: { "Accept-Encoding": req.headers["accept-encoding"] || "identity" } }, (r) => {
    const headers = { "Cache-Control": "no-store" };
    for (const h of ["content-type", "content-length", "content-encoding", "x-neuron-tip"]) if (r.headers[h]) headers[h] = r.headers[h];
    res.writeHead(r.statusCode, headers);
    r.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) sendJson(res, 502, { error: "down", message: "The chain isn't answering right now" });
    else res.destroy();
  });
  res.on("close", () => {
    up.destroy();
    done();
  });
  up.end();
}

module.exports = { proxySync };
