import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { openExplorer } from "../index.ts";
import { infoOf } from "./chain-parts.ts";

const LIMIT = { timeout: 20_000 };

function roundsOf() {
  const waits: number[] = [];
  const due: (() => void)[] = [];
  let wake = () => {};
  const later = (run: () => void, ms: number) => {
    waits.push(ms);
    due.push(run);
    wake();
  };
  const next = async () => {
    while (!due.length) await new Promise<void>((resolve) => { wake = resolve; });
    const run = due.shift();
    assert.ok(run);
    return run;
  };
  return { later, next, waits };
}

async function watching(t: TestContext, { answers }: { answers: boolean }) {
  const chain: { answers: boolean; asked: string[] } = { answers, asked: [] };
  const node = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const calls: { id: number; method: string }[] = JSON.parse(body);
    chain.asked.push(...calls.map(({ method }) => method));
    if (!chain.answers) return res.destroy();
    return res.end(JSON.stringify(calls.map(({ id, method }) => ({ id, result: method === "getSlot" ? 3 : [] }))));
  });
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    node.close();
    node.closeAllConnections();
  });
  const url = `http://127.0.0.1:${(node.address() as AddressInfo).port}`;
  const rounds = roundsOf();
  const explorer = openExplorer({ url: () => url, node: () => "node", info: () => infoOf({ model: "model", cast: [{ session: "story" }], turns: [] }) }, { now: () => 0, later: rounds.later });
  const roundsAsked = () => chain.asked.filter((method) => method === "getSlot").length;
  return { chain, explorer, rounds, roundsAsked };
}

test("the first page is read ahead at once, and again two seconds after each round", LIMIT, async (t) => {
  const { rounds, roundsAsked } = await watching(t, { answers: true });

  const second = await rounds.next();
  assert.equal(roundsAsked(), 1);
  second();
  await rounds.next();

  assert.deepEqual([roundsAsked(), rounds.waits], [2, [2_000, 2_000]]);
});

test("the first page's blocks are read from the node, and then health says ready", LIMIT, async (t) => {
  const { chain, explorer, rounds } = await watching(t, { answers: true });

  await rounds.next();

  assert.deepEqual([chain.asked[0], chain.asked.filter((method) => method === "getBlock").length, explorer.stats().ready], ["getSlot", 4, true]);
});

test("a node that doesn't answer yet is asked again on the next round, and then the page is ready", LIMIT, async (t) => {
  const { chain, explorer, rounds } = await watching(t, { answers: false });

  const second = await rounds.next();
  assert.equal(explorer.stats().ready, false);
  chain.answers = true;
  second();
  await rounds.next();

  assert.equal(explorer.stats().ready, true);
});
