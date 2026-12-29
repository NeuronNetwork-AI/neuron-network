import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { createApi } from "../../contract/index.ts";
import { Holders, HolderError, walletGateRoutes } from "../index.ts";
import { SignInAnswers } from "../schemas.ts";
import type { WalletGateParts } from "../index.ts";
import type { HoldersOptions } from "../holders.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const NOT_A_SIGN_IN = "That isn't a sign-in this page made. Try again.";

type GateHolders = NonNullable<WalletGateParts["holders"]>;
const ANSWERS: Partial<Record<number, { parse: (answer: unknown) => unknown }>> = SignInAnswers;

const fakeHolders = (fake: object): GateHolders => fake as GateHolders;

async function served(t: TestContext, { holders, allowed = () => true }: { holders: GateHolders | null; allowed?: () => boolean }) {
  const costs: [client: string, calls: number | undefined][] = [];
  const said: string[] = [];
  const api = createApi({ features: [walletGateRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0 && allowed(), holders })], log: (line) => said.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => {
    api.answer(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const call = async (body?: object | string, { method = "POST", at = "/feed/holder" } = {}) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${at}`, { method, body: typeof body === "object" ? JSON.stringify(body) : body ?? null, headers: { "x-real-ip": "10.0.0.1" } });
    const text = await r.text();
    if (r.status !== 200 && text) {
      const contract = ANSWERS[r.status];
      assert.ok(contract, `no answer in the contract for ${r.status}`);
      contract.parse(JSON.parse(text));
    }
    return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  return { call, costs, said };
}

const holdersOf = (balance: HoldersOptions["balance"]) => new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, balance });

function signed(holders: Holders, wallet: Keypair, signer = wallet) {
  const message = holders.prepare({ wallet: wallet.publicKey.toBase58() }).sign;
  return { message, signature: Buffer.from(ed25519.sign(Buffer.from(message), signer.secretKey.slice(0, 32))).toString("base64") };
}

test("a holder gets the message to sign, then a pass the gate takes", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call, costs } = await served(t, { holders });
  const wallet = Keypair.generate();
  const address = wallet.publicKey.toBase58();

  const first = await call({ wallet: address });
  const signature = Buffer.from(ed25519.sign(Buffer.from(first.body.sign), wallet.secretKey.slice(0, 32))).toString("base64");
  const second = await call({ message: first.body.sign, signature });

  assert.deepEqual([first.status, first.cache, second.status, second.body.wallet], [200, "no-store", 200, address]);
  assert.equal(await holders.check(second.body.pass), address);
  assert.deepEqual(costs, [["10.0.0.1", 5], ["10.0.0.1", 5]]);
});

test("a wallet that holds none gets an ordinary answer and no pass", async (t) => {
  const holders = holdersOf(async () => 0n);
  const { call } = await served(t, { holders });

  const answer = await call(signed(holders, Keypair.generate()));

  assert.deepEqual([answer.status, answer.body], [200, { none: true, message: "This wallet doesn't hold any NEURON. The model is open to wallets that do." }]);
  assert.equal(holders.info().passes, 0);
});

test("a message signed by another wallet gets no pass", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });

  const answer = await call(signed(holders, Keypair.generate(), Keypair.generate()));

  assert.deepEqual([answer.status, answer.body.error], [400, "signature"]);
  assert.equal(holders.info().passes, 0);
});

test("a signature that is there but empty is judged as one, not sent back to step one", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });

  const answer = await call({ wallet: Keypair.generate().publicKey.toBase58(), signature: null });

  assert.deepEqual([answer.status, answer.body.error], [400, "message"]);
});

test("a wallet that can't be looked up gets no pass and is told when to try again", async (t) => {
  const holders = holdersOf(async () => Promise.reject(new Error("no answer")));
  const { call } = await served(t, { holders });

  const answer = await call(signed(holders, Keypair.generate()));

  assert.deepEqual([answer.status, answer.body.error, answer.body.retryIn], [503, "lookup", 60]);
  assert.equal(holders.info().passes, 0);
});

test("the eleventh sign-in from one address in ten minutes is refused", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });
  const statuses: number[] = [];

  for (let i = 0; i < 11; i++) statuses.push((await call(signed(holders, Keypair.generate()))).status);

  assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
});

test("where nothing is kept for holders the route says so, and costs nothing", async (t) => {
  const { call, costs } = await served(t, { holders: null });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [404, { error: "closed", message: "No model here is kept for holders right now." }]);
  assert.deepEqual(costs, []);
});

test("a viewer past the allowance is refused before the wallet is looked at", async (t) => {
  const { call } = await served(t, { holders: fakeHolders({ prepare: () => assert.fail("looked at") }), allowed: () => false });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 }]);
});

const PADDING = JSON.stringify({ wallet: "" }).length;
const REFUSED: [string, object | string, number, string, string][] = [
  ["a body that isn't JSON", "{", 400, "body", NOT_A_SIGN_IN],
  ["an empty body", "", 400, "body", NOT_A_SIGN_IN],
  ["a list", "[]", 400, "body", NOT_A_SIGN_IN],
  ["nothing at all, as JSON says it,", "null", 400, "body", NOT_A_SIGN_IN],
  ["a body of 4,096 bytes", { wallet: "x".repeat(4096 - PADDING) }, 400, "wallet", "That isn't a Solana wallet address."],
  ["a body of 4,097 bytes", { wallet: "x".repeat(4097 - PADDING) }, 413, "size", NOT_A_SIGN_IN],
];
for (const [what, body, status, error, message] of REFUSED) {
  test(`${what} is answered ${status} ${error}`, async (t) => {
    const { call } = await served(t, { holders: holdersOf(async () => 5n) });

    const answer = await call(body);

    assert.deepEqual([answer.status, answer.body], [status, { error, message }]);
  });
}

test("an error nobody expected, in either step, says only that something went wrong, and is logged", async (t) => {
  const fault = () => new Error("the detail");
  const { call, said } = await served(t, { holders: fakeHolders({ prepare: () => { throw fault(); }, signIn: async () => { throw fault(); } }) });

  for (const body of [{}, { signature: "" }]) {
    const answer = await call(body);
    assert.deepEqual([answer.status, answer.body], [500, { error: "server", message: "Something went wrong here. Try again in a moment." }]);
  }
  assert.deepEqual(said.map((line) => line.split("\n")[0]), Array(2).fill("POST /feed/holder failed: Error: the detail"));
});

test("a refusal carries its own status, code and wait", async (t) => {
  const { call } = await served(t, { holders: fakeHolders({ prepare: () => { throw new HolderError("busy", 503, "Later.", 7); } }) });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [503, { error: "busy", message: "Later.", retryIn: 7 }]);
});

test("only a post to the exact address is taken, and nothing else costs a call", async (t) => {
  const { call, costs } = await served(t, { holders: holdersOf(async () => 5n) });

  const elsewhere: [method: string, at: string][] = [["GET", "/feed/holder"], ["PUT", "/feed/holder"], ["OPTIONS", "/feed/holder"], ["POST", "/feed/holder/"], ["POST", "/feed/Holder"], ["POST", "/feed/hold%65r"]];
  for (const [method, at] of elsewhere) {
    const { status, body } = await call(undefined, { method, at });
    assert.deepEqual([status, body], [404, ""], `${method} ${at}`);
  }
  assert.deepEqual(costs, []);
  assert.equal((await call("{}", { at: "/feed/holder?x=1" })).status, 400);
});

test("answers are JSON that nothing keeps, a refusal's too", async (t) => {
  const { call } = await served(t, { holders: holdersOf(async () => 5n) });

  const sent: [body: object | string, status: number][] = [[{ wallet: Keypair.generate().publicKey.toBase58() }, 200], ["{", 400]];
  for (const [body, status] of sent) {
    const answer = await call(body);
    assert.deepEqual([answer.status, answer.type, answer.cache], [status, "application/json", "no-store"]);
  }
});

test("a body that can't be read costs five calls too", async (t) => {
  const { call, costs } = await served(t, { holders: holdersOf(async () => 5n) });

  await call("{");
  await call("x".repeat(4097));

  assert.deepEqual(costs, [["10.0.0.1", 5], ["10.0.0.1", 5]]);
});

test("a closed gate says so whatever it is sent", async (t) => {
  const { call } = await served(t, { holders: null });

  for (const body of ["{", "x".repeat(4097)]) assert.deepEqual([(await call(body)).status, (await call(body)).body.error], [404, "closed"]);
});

test("one sign-in sent twice at the same moment gives one pass", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });
  const once = signed(holders, Keypair.generate());

  const answers = await Promise.all([call(once), call(once)]);

  assert.deepEqual(answers.map(({ status, body }) => [status, body.error]).sort(), [[200, undefined], [400, "again"]]);
  assert.equal(holders.info().passes, 1);
});

test("a holder is told until when the pass is good, and the dollars that were asked for, if any were", async (t) => {
  const NOW = Date.parse("2026-12-21T14:00:00.000Z");
  const rules: [Partial<HoldersOptions>, number | null][] = [
    [{}, null],
    [{ minUsd: 50, price: async () => ({ usd: 1, decimals: 6 }) }, 50],
    [{ minUsd: 50, price: async () => ({ usd: 1, decimals: 6 }), testDay: { ms: 60_000, minWhole: 1 } }, null],
  ];
  for (const [rule, minUsd] of rules) {
    const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => NOW, balance: async () => 60_000_000n, ...rule });
    const { call } = await served(t, { holders });
    const wallet = Keypair.generate();

    const { status, body } = await call(signed(holders, wallet));

    const { pass, ...rest } = body;
    assert.deepEqual([status, typeof pass, rest], [200, "string", { wallet: wallet.publicKey.toBase58(), until: Date.parse("2026-12-22T14:00:00.000Z"), minUsd }]);
  }
});

test("sign-ins are counted for each viewer alone", async (t) => {
  const viewers: string[] = [];
  const { call } = await served(t, { holders: fakeHolders({ signIn: async (_body: unknown, viewer: string) => { viewers.push(viewer); return {}; } }) });

  await call({ signature: "" });

  assert.deepEqual(viewers, ["10.0.0.1"]);
});
