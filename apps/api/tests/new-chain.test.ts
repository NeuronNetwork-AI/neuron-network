import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { freePort, place, runServer } from "./server-run.ts";

const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const FEATURES = ["--keep-chain", "--picks", "--characters", "--operators"];

const TEN_PICKS = Array.from({ length: 10 }, (_, n) => `Line ${n + 1}: good\n`).join("");
const picksFor = (chain: string): string =>
  `Neuron Network: my picks on the live story\n\n${TEN_PICKS}Sheet: ${"ab".repeat(32)}\n\nWallet: ${WALLET}\nChain: ${chain}\nTime: ${new Date().toISOString()}\n\nSigning this costs nothing and moves no funds. Your picks and wallet address are public.`;
const reportFor = (genesis: string): string => `Neuron Network: an operator's report\n${JSON.stringify({ v: 1, genesis, key: WALLET, slot: 9, blockhash: WALLET, stateRoot: "ab".repeat(32), since: 1, from: 1, checked: 8, software: "neuron-node 0.1.0", at: 1 })}`;

test("when the chain is lost while the server runs, picks, profiles and operators' reports are all for the new one", { timeout: 90_000 }, async (t) => {
  const dir = place(t);
  fs.writeFileSync(path.join(dir, "story.jsonl"), "");
  const run = runServer(t, dir, { args: ["--model", "smollm2-360m-instruct", "--port", String(await freePort()), "--pause-ms", "1500", ...FEATURES], settings: { TERMINAL_STATE: path.join(dir, "state.json"), STAND_INS_BREAK: "the whole chain" } });
  const at = await run.url();
  await run.until(async () => fetch(`${at}/health`).then((r) => r.ok, () => false));
  const chainNow = async (): Promise<string> => (await (await fetch(`${at}/rpc/info`)).json() as { genesis: { blockhash: string } }).genesis.blockhash;
  const post = async (to: string, body: object) => (await fetch(at + to, { method: "POST", body: JSON.stringify(body) })).json() as Promise<{ error?: string; sign?: string }>;
  const old = await chainNow();
  await run.until(() => /^chain 2 /m.test(run.said()));
  const chain = await chainNow();
  assert.notEqual(chain, old);

  const errors = async (genesis: string) => [
    (await post("/feed/picks", { message: picksFor(genesis), signature: "x" })).error,
    (await post("/feed/operators", { message: reportFor(genesis), signature: "x" })).error,
  ];

  assert.deepEqual(await errors(old), ["chain", "chain"]);
  assert.deepEqual(await errors(chain), ["signature", "stale"]);
  assert.match((await post("/feed/profile", { wallet: WALLET, character: { name: "Pip", trait: "shy", type: "cat", love: "the moon" } })).sign ?? "", new RegExp(`Chain: ${chain}\n`));
});
