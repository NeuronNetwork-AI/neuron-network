import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { askNode } from "../node.ts";

type Posted = { id: number; method: string };

async function nodeSaying(t: TestContext, answerTo: (calls: Posted[]) => unknown, giveUpAfter?: (ms: number) => AbortSignal) {
  const asked: Posted[][] = [];
  const node = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const calls: Posted[] = JSON.parse(body);
    asked.push(calls);
    res.end(JSON.stringify(answerTo(calls)));
  });
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    node.close();
    node.closeAllConnections();
  });
  return { asked, ask: askNode(() => `http://127.0.0.1:${(node.address() as AddressInfo).port}`, giveUpAfter) };
}

test("calls go to the node in one request, each under its place", async (t) => {
  const { asked, ask } = await nodeSaying(t, (calls) => calls.map(({ id, method }) => ({ id, result: method })));

  await ask([["getSlot", []], ["getBlock", [7]]]);

  assert.deepEqual(asked, [[{ jsonrpc: "2.0", id: 0, method: "getSlot", params: [] }, { jsonrpc: "2.0", id: 1, method: "getBlock", params: [7] }]]);
});

test("answers are matched to their calls, whatever their order, and one left out is missing", async (t) => {
  const { ask } = await nodeSaying(t, () => [{ id: 2, error: { code: -1 } }, { id: 0, result: { a: 1 } }]);

  assert.deepEqual(await ask([["a", []], ["b", []], ["c", []]]), [{ json: '{"a":1}' }, undefined, { error: { code: -1 } }]);
});

test("a node that answers without a list is understood", async (t) => {
  const { ask } = await nodeSaying(t, () => ({ id: 0, result: null }));

  assert.deepEqual(await ask([["getTransaction", ["not yet"]]]), [{ json: "null" }]);
});

test("a node gets ten seconds to answer, then it is given up on", async (t) => {
  const waits: number[] = [];
  const patience = new AbortController();
  const giveUpAfter = (ms: number) => {
    waits.push(ms);
    return patience.signal;
  };
  const { ask } = await nodeSaying(t, () => patience.abort(new Error("too slow")), giveUpAfter);

  await assert.rejects(ask([["getSlot", []]]), /too slow/);
  assert.deepEqual(waits, [10_000]);
});
