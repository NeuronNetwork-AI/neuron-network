import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import { CHAIN, MINUTE, newWallet, signatureOf, START } from "./holders-bench.ts";
import { Holders, walletGateRoutes } from "../index.ts";
import type { WalletGateParts } from "../index.ts";
import { HolderPass, HoldsTooLittle, SignInAnswers, SignInPosted } from "../schemas.ts";
import { WordsToSign } from "../../signatures/index.ts";

type Options = Partial<ConstructorParameters<typeof Holders>[0]>;
type Call = (body: object | string) => Promise<{ status: number; body: unknown }>;

const LIMIT = { timeout: 20_000 };
const DOLLAR = async () => ({ usd: 1, decimals: 6 });
const down = async () => Promise.reject(new Error("no answer"));

const gate = (options: Options = {}): Holders => new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => START, balance: async () => 60_000_000n, ...options });

async function posting(t: TestContext, parts: Partial<WalletGateParts>): Promise<Call> {
  const api = createApi({ features: [walletGateRoutes({ allowed: () => true, holders: gate(), ...parts })], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/holder`;
  return async (body) => {
    const answer = await fetch(at, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() };
  };
}

function signed({ change = (text: string) => text, signer }: { change?: (text: string) => string; signer?: Keypair } = {}) {
  const wallet = Keypair.generate();
  const message = change(gate().prepare({ wallet: wallet.publicKey.toBase58() }).sign);
  return { message, signature: signatureOf(signer ?? wallet, message) };
}

const PASSING: [string, Options, number | null][] = [
  ["any amount counts", {}, null],
  ["dollars count", { minUsd: 50, price: DOLLAR }, 50],
  ["dollars count, but not yet", { minUsd: 50, price: DOLLAR, minFrom: START + MINUTE }, null],
  ["the wallet is on its test day", { minUsd: 50, price: DOLLAR, testDay: { ms: MINUTE, minWhole: 1 } }, null],
];
for (const [when, options, minUsd] of PASSING) {
  test(`contract and answers agree in both steps when ${when}`, LIMIT, async (t) => {
    const wallet = Keypair.generate();
    const post = await posting(t, { holders: gate(options) });

    const asked = { wallet: wallet.publicKey.toBase58() };
    const { sign } = WordsToSign.parse((await post(asked)).body);
    const answered = { message: sign, signature: signatureOf(wallet, sign) };
    const pass = HolderPass.parse((await post(answered)).body);

    assert.equal(pass.minUsd, minUsd);
    for (const body of [asked, answered]) assert.ok(SignInPosted.safeParse(body).success, Object.keys(body).join());
  });
}

const TURNED_AWAY: [string, Options][] = [
  ["none", { balance: async () => 0n }],
  ["too few dollars", { minUsd: 100, price: DOLLAR }],
  ["too few tokens for its test day", { minUsd: 50, price: DOLLAR, testDay: { ms: MINUTE, minWhole: 100 } }],
];
for (const [what, options] of TURNED_AWAY) {
  test(`contract and answers agree when a wallet holds ${what}`, LIMIT, async (t) => {
    const post = await posting(t, { holders: gate(options) });

    const { status, body } = await post(signed());

    assert.equal(status, 200);
    HoldsTooLittle.parse(body);
  });
}

const broken = (): never => {
  throw new Error("boom");
};
const signInTwice = async (post: Call) => {
  const body = signed();
  await post(body);
  return post(body);
};
const signInOften = async (post: Call) => {
  for (let i = 0; i < 10; i += 1) await post(signed());
  return post(signed());
};

const REFUSED: [keyof typeof SignInAnswers, string, Partial<WalletGateParts>, (post: Call) => ReturnType<Call>][] = [
  [400, "body", {}, (post) => post("nope")],
  [400, "wallet", {}, (post) => post({ wallet: "me" })],
  [400, "message", {}, (post) => post({ message: "Let me in", signature: "" })],
  [400, "chain", {}, (post) => post(signed({ change: (text) => text.replace(CHAIN, newWallet()) }))],
  [400, "site", {}, (post) => post(signed({ change: (text) => text.replaceAll("neuronnetwork.dev", "neuronnetwork.example") }))],
  [400, "action", {}, (post) => post(signed({ change: (text) => text.replace("Sign in as", "Vote as") }))],
  [400, "stale", {}, (post) => post(signed({ change: (text) => text.replace(/^Issued At: .*$/m, `Issued At: ${new Date(START - 1).toISOString()}`) }))],
  [400, "signature", {}, (post) => post(signed({ signer: Keypair.generate() }))],
  [400, "again", {}, signInTwice],
  [404, "closed", { holders: null }, (post) => post({})],
  [413, "size", {}, (post) => post("x".repeat(4097))],
  [429, "rate", { allowed: () => false }, (post) => post({})],
  [429, "rate", {}, signInOften],
  [500, "server", { allowed: broken }, (post) => post({})],
  [503, "lookup", { holders: gate({ balance: down }) }, (post) => post(signed())],
  [503, "busy", { holders: gate({ limits: { lookupsPerMin: 0 } }) }, (post) => post(signed())],
  [503, "price", { holders: gate({ minUsd: 50, price: down }) }, (post) => post(signed())],
];

test("contract and answers agree in every refusal", LIMIT, async (t) => {
  for (const [status, code, parts, ask] of REFUSED) {
    const answer = await ask(await posting(t, parts));

    assert.equal(answer.status, status, code);
    const refused = SignInAnswers[status].parse(answer.body);
    assert.equal("error" in refused && refused.error, code);
  }
});

test("the contract names no refusal that the gate never gives", () => {
  const { 200: _taken, ...refusals } = SignInAnswers;
  const inContract = Object.entries(refusals).flatMap(([status, { shape }]) => shape.error.options.map((code) => `${status} ${code}`));

  assert.deepEqual(inContract.sort(), [...new Set(REFUSED.map(([status, code]) => `${status} ${code}`))].sort());
});
