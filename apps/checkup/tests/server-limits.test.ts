import { test } from "node:test";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Checkup } from "./fake-mainnet.ts";
import { made, WALLET, checkup } from "./fake-mainnet.ts";

const NOON = Date.UTC(2030, 0, 15, 12, 0, 0);
const clockAt = (t: TestContext, now: number) => t.mock.timers.enable({ apis: ["Date"], now });
const reads = (app: Checkup, method: string) => app.calls.filter((m) => m === method).length;

test("two checks of one address at the same moment share one read of the chain", async (t) => {
  const app = await checkup(t);

  const replies = await Promise.all([app.scan(), app.scan()]);

  assert.deepEqual(replies.map((r) => r.status), [200, 200]);
  assert.equal(reads(app, "getAccountInfo"), 1);
});

test("a scan is still answered from memory at exactly two minutes, and read again just after", async (t) => {
  clockAt(t, NOON);
  const app = await checkup(t);
  await app.scan();

  t.mock.timers.setTime(NOON + 120_000);
  await app.scan();
  const atTwoMinutes = reads(app, "getAccountInfo");
  t.mock.timers.setTime(NOON + 120_001);
  await app.scan();

  assert.deepEqual([atTwoMinutes, reads(app, "getAccountInfo")], [1, 2]);
});

test("a blockhash is reused for under ten seconds and then fetched again", async (t) => {
  clockAt(t, NOON);
  const app = await checkup(t);
  await app.send("blockhash");

  t.mock.timers.setTime(NOON + 9_999);
  await app.send("blockhash");
  const justBefore = reads(app, "getLatestBlockhash");
  t.mock.timers.setTime(NOON + 10_000);
  await app.send("blockhash");

  assert.deepEqual([justBefore, reads(app, "getLatestBlockhash")], [1, 2]);
});

for (const route of ["permissions", "blockhash"]) {
  test(`a visitor's 41st ${route} request in ten minutes is refused, and allowed in the next ten`, async (t) => {
    clockAt(t, NOON);
    const app = await checkup(t);
    const ask = async () => (await (route === "blockhash" ? app.send(route) : app.post(route, { address: WALLET }))).status;
    const first: number[] = [];
    for (let i = 0; i < 40; i++) first.push(await ask());

    const over = await ask();
    t.mock.timers.setTime(NOON + 600_000);
    const later = await ask();

    assert.deepEqual([first.filter((s) => s === 200).length, over, later], [40, 429, 200]);
  });
}

test("the day's cap starts again after midnight UTC, and health counts today's scans only", async (t) => {
  clockAt(t, NOON);
  const app = await checkup(t, {}, { CHECKUP_DAILY_SCANS: "1" });
  await app.scan();
  const capped = await app.scan(made("4th3", "x", "1111"));
  const today = await app.send("health");

  t.mock.timers.setTime(Date.UTC(2030, 0, 16, 0, 0, 0));
  const tomorrow = await app.send("health");
  const again = await app.scan(made("4th3", "x", "1111"));

  assert.deepEqual(today.body, { ok: true, scansToday: 1, cap: 1 });
  assert.equal(tomorrow.body.scansToday, 0);
  assert.deepEqual([capped.status, again.status], [503, 200]);
});

test("a server with no RPC set says it isn't set up and reads nothing", async (t) => {
  const app = await checkup(t, {}, { CHECKUP_RPC: "" });

  const reply = await app.scan();
  const health = await app.send("health");

  assert.deepEqual(reply, { status: 503, body: { error: "The check-up isn't set up on this server." } });
  assert.equal(health.body.ok, false);
  assert.deepEqual(app.calls, []);
});

const REFUSED_BODIES: [what: string, body: string][] = [
  ["is JSON null", "null"],
  ["is empty", ""],
  ["holds a number as the address", '{"address":5}'],
  ["is cut off", '{"address":"7xKp'],
];
for (const [what, body] of REFUSED_BODIES) {
  test(`a request whose body ${what} is refused without reading the chain`, async (t) => {
    const app = await checkup(t);

    const reply = await app.post("scan", body);

    assert.equal(reply.status, 400);
    assert.deepEqual(app.calls, []);
  });
}

test("an address pasted with spaces and a newline around it is accepted", async (t) => {
  const app = await checkup(t);

  const reply = await app.post("scan", { address: `  ${WALLET}\n` });

  assert.deepEqual([reply.status, reply.body.address], [200, WALLET]);
});

test("a body of exactly 1024 bytes is read and one byte more is refused", async (t) => {
  const app = await checkup(t);
  const body = JSON.stringify({ address: WALLET });

  const fits = await app.post("scan", body.padEnd(1024, " "));
  const over = await app.post("scan", body.padEnd(1025, " "));

  assert.deepEqual([fits.status, over.status, over.body.error], [200, 400, "too large"]);
});
