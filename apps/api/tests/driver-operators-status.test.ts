import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { startDriver, skipWithout, CHAT_DRIVER_NEEDS } from "./driver-start.ts";
import type { RunningDriver } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
const address = () => Keypair.generate().publicKey.toBase58();
const listed = address();
let driver: RunningDriver;
let genesis: string;
test.before(async () => {
  if (skip) return;
  driver = await startDriver({ args: ["--lane"], settings: { LANE_OPERATORS: listed, LANE_INVITE_KEY: address() } });
  genesis = ((await (await fetch(`${driver.url}/rpc/info`)).json()) as { genesis: { blockhash: string } }).genesis.blockhash;
}, { timeout: 90_000 });
test.after(() => driver && driver.stop());

async function status(query: string): Promise<[code: number, body: { state?: string; error?: string }]> {
  const r = await fetch(`${driver.url}/feed/operators/status${query}`);
  return [r.status, (await r.json()) as { state?: string; error?: string }];
}
const stateOf = async (key: string) => (await status(`?key=${key}`))[1].state;

async function join(machine: Keypair, from: string, signer = machine): Promise<number> {
  const body = `Neuron Network: a machine asks to be invited to write\n${JSON.stringify({ v: 1, genesis, at: Math.floor(Date.now() / 1000), call: {} })}`;
  const signature = Buffer.from(ed25519.sign(Buffer.from(body), signer.secretKey.slice(0, 32))).toString("base64");
  const headers = { "x-real-ip": from, "x-neuron-key": machine.publicKey.toBase58(), "x-neuron-signature": signature };
  const r = await fetch(`${driver.url}/sync/work/join`, { method: "POST", headers, body });
  await r.arrayBuffer();
  return r.status;
}

test("a key on the list is shown as let in", { skip }, async () => {
  assert.deepEqual(await status(`?key=${listed}`), [200, { state: "invited" }]);
});

test("a key nobody has heard of is shown as not known", { skip }, async () => {
  assert.deepEqual(await status(`?key=${address()}`), [200, { state: "unknown" }]);
});

test("a machine that has asked to join is shown as waiting", { skip }, async () => {
  const machine = Keypair.generate();

  const answered = await join(machine, "10.1.0.1");

  assert.equal(answered, 200);
  assert.equal(await stateOf(machine.publicKey.toBase58()), "waiting");
});

test("a request to join signed by another key leaves the machine not known", { skip }, async () => {
  const machine = Keypair.generate();

  const answered = await join(machine, "10.1.0.2", Keypair.generate());

  assert.equal(answered, 403);
  assert.equal(await stateOf(machine.publicKey.toBase58()), "unknown");
});

const MALFORMED: [what: string, query: string][] = [
  ["no key at all", ""],
  ["an empty key", "?key="],
  ["words", "?key=not-a-key"],
  ["a key one character short", `?key=${"1".repeat(31)}`],
  ["a key with a space after it", `?key=${listed}%20`],
  ["a very long key", `?key=${"2".repeat(5000)}`],
];
for (const [what, query] of MALFORMED) {
  test(`asking about ${what} is answered 400`, { skip }, async () => {
    const [code, body] = await status(query);

    assert.equal(code, 400);
    assert.equal(body.error, "key");
  });
}

test("one address may send five requests to join an hour, and another address still may", { skip }, async () => {
  const answered: number[] = [];
  for (let i = 0; i < 6; i++) answered.push(await join(Keypair.generate(), "10.1.0.3"));
  const elsewhere = await join(Keypair.generate(), "10.1.0.4");

  assert.deepEqual(answered, [200, 200, 200, 200, 200, 429]);
  assert.equal(elsewhere, 200);
});

test("requests to join that the node refuses use none of an address's five", { skip }, async () => {
  const machine = Keypair.generate();
  const refused: number[] = [];
  for (let i = 0; i < 6; i++) refused.push(await join(machine, "10.1.0.5", Keypair.generate()));

  const taken = await join(machine, "10.1.0.5");

  assert.deepEqual(refused, [403, 403, 403, 403, 403, 403]);
  assert.equal(taken, 200);
});
