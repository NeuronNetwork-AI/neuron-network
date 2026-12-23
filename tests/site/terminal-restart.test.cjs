const test = require("node:test");
const assert = require("node:assert/strict");
const { openTerminal } = require("./terminal-page.cjs");

const MINUTE_THE_SITE_HOLDS_A_REQUEST = 60_000;
const HOLDERS = { id: "big", name: "Big", line: "A bigger model.", holders: true };
const wallet = { name: "Testwallet", address: "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz", sign: async () => new Uint8Array([9]) };
const connected = { current: () => wallet, choices: () => [], resume: async () => null, base64: () => "CQ==" };

async function openTimed(options = {}) {
  const waits = [];
  const timeout = (ms) => {
    waits.push(ms);
    return AbortSignal.timeout(ms);
  };
  const page = await openTerminal({ ...options, globals: { EventSource: class {}, AbortSignal: { timeout }, ...options.globals } });
  waits.length = 0;
  return { ...page, waits };
}

test("a message waits longer than the minute the site holds it through a restart", async () => {
  const page = await openTimed();

  await page.say("hello");

  assert.equal(page.posted().length, 1);
  assert.ok(page.waits[0] > MINUTE_THE_SITE_HOLDS_A_REQUEST, `it gives up after ${page.waits[0]} ms`);
});

test("signing in with a wallet waits longer than that minute too", async () => {
  const page = await openTimed({ models: [HOLDERS], globals: { NeuronWallet: connected } });

  page.$("[data-wallet-card] .btn").click();
  await page.settle();

  assert.deepEqual(page.posted(), [{ wallet: wallet.address }]);
  assert.ok(page.waits[0] > MINUTE_THE_SITE_HOLDS_A_REQUEST, `it gives up after ${page.waits[0]} ms`);
});
