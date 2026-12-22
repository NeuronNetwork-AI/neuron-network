"use strict";

const { proxyRpc, readsOf } = require("./window.cjs");

function explorerRoutes({ allowed, chain, notices, log = console.error }) {
  const reads = readsOf(chain);
  let told = false;
  // Said once per run, so the deploy log shows whether viewers get an allowance each.
  const tellSource = (source) => {
    if (told) return;
    told = true;
    log(`rpc: viewers told apart by ${source}`);
  };

  const calls = (req, res) => proxyRpc(req, res, { reads, allowed, notices, tellSource }).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });

  const info = (req, res) => {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
    res.end(JSON.stringify(chain.info()));
  };

  const routes = [
    { method: "POST", path: "/rpc", answer: calls },
    { method: "any", path: "/rpc/info", answer: info },
  ];
  const find = (method, url) => routes.find((r) => (r.method === "any" || r.method === method) && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res),
    stats: () => reads.stats(),
  };
}

module.exports = { explorerRoutes };
