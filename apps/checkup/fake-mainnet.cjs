"use strict";
const http = require("node:http");
const { text } = require("node:stream/consumers");
const D = require("../site/checkup/detect.js");

const made = (start, filler, end) => `${start}${filler.padEnd(36, "a")}${end}`;
const WALLET = made("7xKp", "w", "9aF2");
const REAL = made("4Kqm", "real", "Zt7P");

const transfer = (source, destination, lamports) => ({ program: "system", parsed: { type: "transfer", info: { source, destination, lamports } } });

const tokenAccount = (pubkey, info = {}, program = D.TOKEN) => ({
  pubkey,
  account: { owner: program, lamports: 2039280, data: { parsed: { type: "account", info: { mint: D.WSOL, owner: WALLET, tokenAmount: { amount: "0", decimals: 9 }, ...info } } } },
});

const delegated = (n, program) => tokenAccount(made("Acct", `n${n}z`, "1111"), { delegate: made("De1g", "x", "1111"), delegatedAmount: { amount: "5" } }, program);

function transaction(sig, time, signer, instructions) {
  const touched = instructions.flatMap((i) => [i.parsed.info.source, i.parsed.info.destination]);
  const keys = [...new Set([signer, ...touched])].map((pubkey) => ({ pubkey, signer: pubkey === signer }));
  return { slot: time, blockTime: time, meta: { err: null }, transaction: { signatures: [sig], message: { accountKeys: keys, instructions } } };
}

const paid = (sig, time, to = REAL) => transaction(sig, time, WALLET, [transfer(WALLET, to, 5_000_000_000)]);
const dusted = (sig, time, from) => transaction(sig, time, from, [transfer(from, WALLET, 1)]);

const emptyWallet = {
  getAccountInfo: () => ({ result: { value: null } }),
  getTokenAccountsByOwner: () => ({ result: { value: [] } }),
  getTransactionsForAddress: () => ({ result: { data: [] } }),
  getSignaturesForAddress: () => ({ result: [] }),
  getTransaction: () => ({ result: null }),
  getLatestBlockhash: () => ({ result: { value: { blockhash: D.SYSTEM, lastValidBlockHeight: 99 } } }),
};

const listening = (server) => new Promise((done) => server.on("listening", () => done(`http://127.0.0.1:${server.address().port}`)));

function stop(server) {
  server.closeAllConnections();
  server.close();
}

async function fakeSolana(answers) {
  const calls = [];
  const table = { ...emptyWallet, ...answers };
  const server = http.createServer(async (req, res) => {
    const { method, params } = JSON.parse(await text(req));
    calls.push(method);
    const reply = table[method](params);
    res.writeHead(reply.status || 200, { "content-type": "application/json" });
    res.end(reply.raw ?? JSON.stringify({ jsonrpc: "2.0", id: 1, ...reply }));
  });
  server.listen(0, "127.0.0.1");
  return { server, calls, url: await listening(server) };
}

function startWith(settings) {
  const before = { ...process.env };
  Object.assign(process.env, settings);
  delete require.cache[require.resolve("./server.cjs")];
  try {
    return require("./server.cjs").start(0);
  } finally {
    process.env = before;
  }
}

function visitor(url) {
  const send = async (path, init = {}) => {
    const r = await fetch(`${url}/checkup/${path}`, init);
    return { status: r.status, body: await r.json() };
  };
  const post = (path, body) => send(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  const scan = (address = WALLET) => post("scan", { address });
  return { send, post, scan };
}

async function checkup(t, answers = {}, env = {}) {
  const solana = await fakeSolana(answers);
  t.mock.method(console, "log", () => {});
  const errors = t.mock.method(console, "error", () => {});
  const server = startWith({ CHECKUP_RPC: solana.url, CHECKUP_DAILY_SCANS: "2000", HELIUS_API_KEY: "", ...env });
  t.after(() => {
    stop(server);
    stop(solana.server);
  });
  const logged = () => errors.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
  return { ...visitor(await listening(server)), calls: solana.calls, rpc: solana.server, logged };
}

module.exports = { made, WALLET, REAL, transfer, tokenAccount, delegated, transaction, paid, dusted, checkup, stop };
