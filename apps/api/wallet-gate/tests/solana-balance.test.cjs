"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { NEURON_MINT } = require("../index.ts");
const { newWallet } = require("../holders-bench.ts");
const { readBalance } = require("../solana-balance.ts");

const RPC = "https://rpc.example";
const balanceOf = async (wallet, { fetch }) => (await readBalance({ rpc: RPC, wallet, mint: NEURON_MINT, fetch })).amount;

function rpc(accounts, { status = 200, error = null } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const value = accounts.map((a) => ({ pubkey: Keypair.generate().publicKey.toBase58(), account: { data: { parsed: { info: { mint: a.mint, owner: a.owner, tokenAmount: { amount: a.amount } } } } } }));
    return { ok: status === 200, status, json: async () => (error ? { error } : { result: { value } }) };
  };
  return { fetch, calls };
}

test("a wallet's balance is its token accounts for the mint, added up", async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const two = rpc([
    { mint: NEURON_MINT, owner: wallet, amount: "1500000" },
    { mint: NEURON_MINT, owner: wallet, amount: "9007199254740993000" },
  ]);
  assert.equal(await balanceOf(wallet, two), 9007199254742493000n);
  assert.deepEqual(two.calls, [{ url: "https://rpc.example", body: { jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint: NEURON_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }] } }]);

  assert.equal(await balanceOf(wallet, rpc([])), 0n);
  assert.equal(await balanceOf(wallet, rpc([{ mint: NEURON_MINT, owner: wallet, amount: "0" }])), 0n);
});

test("an answer that isn't about this wallet and this mint is refused", async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const other = Keypair.generate().publicKey.toBase58();
  const fails = (r) => assert.rejects(balanceOf(wallet, r));
  await fails(rpc([{ mint: other, owner: wallet, amount: "5" }]));
  await fails(rpc([{ mint: NEURON_MINT, owner: other, amount: "5" }]));
  await fails(rpc([{ mint: NEURON_MINT, owner: wallet, amount: "-5" }]));
  await fails(rpc([{ mint: NEURON_MINT, owner: wallet, amount: 5 }]));
  await fails(rpc([], { status: 429 }));
  await fails(rpc([], { error: { code: -32602, message: "Invalid param" } }));
  await fails({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  await fails({ fetch: async () => { throw new Error("no route"); } });
});

test("a provider's refusal is told in its own words, and an answer with nothing in it as no answer", async () => {
  const answered = (body) => balanceOf(newWallet(), { fetch: async () => ({ ok: true, json: async () => body }) });

  await assert.rejects(answered({ error: { message: "slow down" } }), { message: "Solana: slow down" });
  for (const body of [{}, { result: null }, { result: { value: null } }, { result: { value: {} } }]) await assert.rejects(answered(body), { message: "Solana: no answer" });
});

test("a balance is given up on after eight seconds", async (t) => {
  const limits = [];
  t.mock.method(AbortSignal, "timeout", (ms) => (limits.push(ms), new AbortController().signal));

  await assert.rejects(balanceOf(newWallet(), { fetch: async () => ({ ok: false, status: 504 }) }), { message: "Solana answered 504" });

  assert.deepEqual(limits, [8000]);
});
