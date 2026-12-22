"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { WALLET, checkup, stop } = require("./fake-mainnet.cjs");

const NO_ANSWER = "Solana didn't answer in time. Try again in a moment.";
const refusing = { getAccountInfo: () => ({ error: { code: -32000, message: "node is behind" } }) };

for (const route of ["scan", "permissions", "blockhash"]) {
  test(`with the RPC down, ${route} says Solana didn't answer`, async (t) => {
    const app = await checkup(t);
    stop(app.rpc);

    const reply = await (route === "blockhash" ? app.send(route) : app.post(route, { address: WALLET }));

    assert.deepEqual(reply, { status: 502, body: { error: NO_ANSWER } });
  });
}

test("an RPC answering with a web page instead of JSON is asked three times, then given up on", async (t) => {
  const app = await checkup(t, { getLatestBlockhash: () => ({ raw: "<html>gateway</html>" }) });

  const reply = await app.send("blockhash");

  assert.equal(reply.status, 502);
  assert.equal(app.calls.length, 3);
});

test("an RPC that is rate limiting once is asked again and the answer used", async (t) => {
  let asked = 0;
  const value = { blockhash: "abc", lastValidBlockHeight: 7 };
  const app = await checkup(t, { getLatestBlockhash: () => (asked++ ? { result: { value } } : { status: 429, error: { code: 429, message: "Too many requests" } }) });

  const reply = await app.send("blockhash");

  assert.deepEqual(reply, { status: 200, body: value });
});

test("an RPC error answer is not asked again", async (t) => {
  const app = await checkup(t, { getLatestBlockhash: () => ({ error: { code: -32602, message: "bad params" } }) });

  const reply = await app.send("blockhash");

  assert.equal(reply.status, 502);
  assert.equal(app.calls.length, 1);
});

test("an RPC answer with neither a result nor an error is a failure, not an empty set of approvals", async (t) => {
  const app = await checkup(t, { getTokenAccountsByOwner: () => ({}) });

  const reply = await app.post("permissions", { address: WALLET });

  assert.equal(reply.status, 502);
});

test("a history error that is not about a missing method fails the scan instead of reading one by one", async (t) => {
  const app = await checkup(t, { getTransactionsForAddress: () => ({ error: { code: -32005, message: "node is unhealthy" } }) });

  const reply = await app.scan();

  assert.equal(reply.status, 502);
  assert.ok(app.calls.includes("getTransactionsForAddress"));
  assert.ok(!app.calls.includes("getSignaturesForAddress"));
});

test("an RPC saying the history method is not supported is read one by one, whatever its error code", async (t) => {
  const app = await checkup(t, { getTransactionsForAddress: () => ({ error: { code: -32000, message: "method not supported" } }) });

  const reply = await app.scan();

  assert.equal(reply.status, 200);
  assert.ok(app.calls.includes("getSignaturesForAddress"));
});

test("a failed scan is not remembered, so the next one reads again and succeeds", async (t) => {
  let asked = 0;
  const app = await checkup(t, { getAccountInfo: () => (asked++ ? { result: { value: null } } : refusing.getAccountInfo()) });

  const first = await app.scan();
  const second = await app.scan();

  assert.deepEqual([first.status, second.status, second.body.kind], [502, 200, "empty"]);
});

test("an API key quoted in an RPC error never reaches the log", async (t) => {
  const app = await checkup(t, { getLatestBlockhash: () => ({ error: { code: -32000, message: "denied https://x/?api-key=SECRET123" } }) });

  await app.send("blockhash");

  assert.match(app.logged(), /checkup: blockhash failed: .*api-key=\*\*\*/);
  assert.doesNotMatch(app.logged(), /SECRET123/);
});
