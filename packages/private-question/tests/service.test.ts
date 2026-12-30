import test from "node:test";
import assert from "node:assert";
import { once } from "node:events";
import http from "node:http";
import { json } from "node:stream/consumers";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { Registry, serviceAt } from "../registry/index.ts";
import { refusedAs } from "./a-question.ts";
import { accountsFor, nameOf, StandInService } from "./a-registry.ts";

type Call = { readonly method: string; readonly params: readonly unknown[] };

async function solanaAt(t: TestContext, answer: (call: Call) => Promise<unknown>): Promise<number> {
  const server = http.createServer(async (request, response) => {
    response.end(JSON.stringify(await answer((await json(request)) as Call)));
  });
  server.listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  return (server.address() as AddressInfo).port;
}

const bothAt = (port: number) => [serviceAt(`http://127.0.0.1:${port}`), serviceAt(`http://localhost:${port}`)];

test("the list is read over the network, from two addresses", async (t) => {
  const service = new StandInService("behind", accountsFor(2));
  const port = await solanaAt(t, async ({ method, params }) => ({ jsonrpc: "2.0", id: 1, result: await service.ask(method, params) }));
  const read = await new Registry(bothAt(port), "program").read();

  assert.deepStrictEqual(read.map(({ machine }) => machine), [nameOf(0), nameOf(1)]);
});

test("a service that answers with an error or with nonsense counts as no answer", async (t) => {
  for (const reply of [{ error: { code: -32602, message: "excluded" } }, { result: [{ pubkey: 5 }] }, "nonsense"]) {
    const port = await solanaAt(t, async () => reply);
    await assert.rejects(new Registry(bothAt(port), "program").read(), refusedAs("too-few-services"));
  }
});
