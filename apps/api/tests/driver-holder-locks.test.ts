import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { startDriver, skipWithout, CHAT_DRIVER_NEEDS } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
const MINT = "So11111111111111111111111111111111111111112";

async function listen(t: TestContext, answer: (text: string) => unknown): Promise<string> {
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    res.setHeader("content-type", "application/json").end(JSON.stringify(answer(text)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function tokenAccounts(owner: string, amount: string) {
  const info = { mint: MINT, owner, tokenAmount: { amount } };
  return { jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: [{ pubkey: owner, account: { data: { parsed: { info } } } }] } };
}

async function signIn(url: string, keypair: Keypair): Promise<{ pass?: string }> {
  const post = (body: object) => fetch(`${url}/feed/holder`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const { sign: message } = (await (await post({ wallet: keypair.publicKey.toBase58() })).json()) as { sign: string };
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), keypair.secretKey.slice(0, 32))).toString("base64");
  return (await (await post({ message, signature })).json()) as { pass?: string };
}

test("a wallet that got in with $50 still gets in after the terminal restarts at half the price", { skip, timeout: 90_000 }, async (t) => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-driver-locks-"));
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  const accessFile = path.join(state, "access.json");
  fs.writeFileSync(accessFile, "{}");
  const keypair = Keypair.generate();
  const market = { usd: 1 };
  const solana = await listen(t, () => tokenAccounts(keypair.publicKey.toBase58(), "5000"));
  const prices = await listen(t, () => ({ [MINT]: { usdPrice: market.usd, decimals: 2 } }));
  const settings = {
    TERMINAL_STATE: path.join(state, "state.json"),
    GATE_ACCESS_FILE: accessFile,
    GATE_TEST_DAY: "off",
    GATE_MIN_USD: "50",
    GATE_MIN_USD_FROM: "2020-01-01T00:00:00Z",
    HOLDERS_MINT: MINT,
    HOLDERS_RPC_URL: solana,
    HOLDERS_PRICE_URL: prices,
  };
  const before = await startDriver({ args: ["--reader-terminal"], settings });
  const first = await signIn(before.url, keypair).finally(() => before.stop());
  assert.equal(typeof first.pass, "string", JSON.stringify(first));
  market.usd = 0.5;

  const after = await startDriver({ args: ["--reader-terminal"], settings });
  t.after(() => after.stop());
  const again = await signIn(after.url, keypair);

  assert.equal(typeof again.pass, "string", JSON.stringify(again));
});
