import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { startDriver, runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } from "./driver-start.ts";
import type { Settings } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
const FLAGS = ["--lane", "--reader-terminal", "--keep-chain"];
const settings = () => ({ LANE_OPERATORS: Keypair.generate().publicKey.toBase58() });
const addressIn = (file: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8")))).publicKey.toBase58();

test("readers' chats get a key of their own, and only the story's key is kept on the node's cards", { skip, timeout: 90_000 }, async (t) => {
  const driver = await startDriver({ args: FLAGS, settings: settings() });
  t.after(driver.stop);
  const chats = path.join(driver.work, "keys", "chats.json");

  const story = addressIn(path.join(driver.work, "payer.json"));
  const config = JSON.parse(fs.readFileSync(path.join(driver.work, "config.json"), "utf8"));

  assert.deepEqual(config.lane.outside.keep_owners, [story]);
  assert.notEqual(addressIn(chats), story);
  assert.equal(fs.statSync(chats).mode & 0o777, 0o600);
  assert.ok(driver.output.text.includes(`readers' chats are written under ${addressIn(chats)}`), driver.output.text);
});

async function run(t: TestContext, work: string, env: Settings) {
  const driver = runDriver([...FLAGS, "--model", CHAT_MODEL, "--port", "0", "--pause-ms", "600000"], { TERMINAL_WORK: work, ...env });
  const stop = async () => {
    driver.child.kill("SIGTERM");
    await driver.exited;
  };
  t.after(stop);
  const serving = new Promise<string>((resolve) => driver.child.stderr?.on("data", () => driver.output.text.includes("; feed http://") && resolve("started")));
  return { code: await Promise.race([driver.exited, serving]), said: driver.output.text, stop };
}

test("a damaged file for the readers' key stops the next start, without saying what it holds", { skip, timeout: 90_000 }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-chats-key-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const env = settings();
  const first = await run(t, work, env);
  assert.equal(first.code, "started", first.said);
  await first.stop();
  fs.writeFileSync(path.join(work, "keys", "chats.json"), "[231,17,SECRETBYTES");

  const second = await run(t, work, env);

  assert.equal(second.code, 1, second.said);
  assert.match(second.said, /chats\.json is not a readable keypair file/);
  assert.doesNotMatch(second.said, /SECRET|231,17/);
});
