"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { startDriver, skipWithout, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
const address = () => Keypair.generate().publicKey.toBase58();
const listed = address();
const linked = address();
let driver;
test.before(async () => {
  if (skip) return;
  driver = await startDriver({ args: ["--lane", "--reader-terminal", "--keep-chain"], settings: { OPERATORS: "1", LANE_OPERATORS: listed, LANE_INVITE_KEY: address() } });
}, { timeout: 60_000 });
test.after(() => driver && driver.stop());

const keepLinks = (text) => fs.writeFileSync(path.join(driver.work, "data", "lane-links.json"), text);

const askForList = () => fetch(`${driver.url}/feed/operators/list`).catch((e) => assert.fail(`the server didn't answer: ${e.cause?.message}`));

async function operatorsList() {
  const r = await askForList();
  const body = await r.json();
  return { status: r.status, writers: body.writers?.map((w) => w.key), joining: body.pending?.map((p) => [p.key, p.step]) };
}

test("a machine linked to a wallet is on the public list as joining, apart from the ones let in", { skip }, async () => {
  keepLinks(JSON.stringify({ [linked]: { wallet: address(), at: 1796990400, letIn: false } }));

  assert.deepEqual(await operatorsList(), { status: 200, writers: [listed], joining: [[linked, "linked"]] });
});

test("the wallet a joining machine is linked to isn't given out", { skip }, async () => {
  const wallet = address();
  keepLinks(JSON.stringify({ [linked]: { wallet, at: 1796990400, letIn: false } }));

  const said = await (await askForList()).text();

  assert.deepEqual([said.includes(linked), said.includes(wallet)], [true, false]);
});

test("a links file cut short leaves the list up with nobody joining, and the log says why", { skip }, async () => {
  keepLinks('{"');

  assert.deepEqual(await operatorsList(), { status: 200, writers: [listed], joining: [] });
  assert.match(driver.output.text, /operators: the machines joining can't be read/);
});
