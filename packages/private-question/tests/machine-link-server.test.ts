import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fromHex } from "../bytes.ts";
import { isJoinSigned } from "../relay/index.ts";
import { Server } from "../machine-link/server.ts";

const TURN = { pass: "p", turn: 3, tells: [] };

async function answering(t: TestContext, answers: readonly { status: number; body: object }[]) {
  const asked: string[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { status, body: said } = answers[Math.min(asked.length, answers.length - 1)] ?? { status: 500, body: {} };
    asked.push(`${req.url} ${body}`);
    res.writeHead(status).end(JSON.stringify(said));
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  t.after(() => void server.close());
  return { asked, server: new Server(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, new AbortController().signal) };
}

test("the server takes the signature a machine joins with, and no other site's or time's", () => {
  const { join, machine } = JSON.parse(readFileSync(new URL("one-exchange.json", import.meta.url), "utf8"));
  const joining = { machine, at: join.at, signature: fromHex(join.signature) };

  assert.equal(isJoinSigned(join.site, joining), true);
  assert.equal(isJoinSigned("https://another.test", joining), false);
  assert.equal(isJoinSigned(join.site, { ...joining, at: join.at + 1 }), false);
});

test("a turn the server failed on is sent again, word for word", async (t) => {
  const { asked, server } = await answering(t, [{ status: 502, body: {} }, { status: 200, body: { orders: [{ do: "stop", question: "q" }] } }]);

  assert.deepEqual(await server.turn(TURN), [{ do: "stop", question: "q" }]);
  assert.deepEqual(asked, Array(2).fill(`/feed/private/machine/turn ${JSON.stringify(TURN)}`));
});

test("a server that stays too busy is asked five times, and then says so itself", async (t) => {
  const { asked, server } = await answering(t, [{ status: 503, body: { error: "full", message: "Too many are waiting." } }]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turning = assert.rejects(server.turn(TURN), { code: "full", message: "Too many are waiting." });
  while (asked.length < 5) {
    await new Promise(setImmediate);
    t.mock.timers.tick(20_000);
  }
  await turning;

  assert.equal(asked.length, 5);
});

test("a refusal is not tried again, and keeps its code", async (t) => {
  const { asked, server } = await answering(t, [{ status: 401, body: { error: "pass", message: "Join again." } }]);

  await assert.rejects(server.turn(TURN), { code: "pass", message: "Join again." });
  assert.equal(asked.length, 1);
});
