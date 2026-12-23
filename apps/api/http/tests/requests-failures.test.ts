import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { guarded } from "../requests.ts";

async function serving(t: TestContext, handle: Parameters<typeof guarded>[0]) {
  const said: string[] = [];
  const server = http.createServer(guarded(handle, (m) => said.push(m)));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/x`, said };
}

const ANSWER = { error: "server", message: "Something went wrong here. Try again in a moment." };

async function answerTo(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
  return { status: r.status, cache: r.headers.get("cache-control"), body: await r.json() };
}

const THROWN: [what: string, thrown: unknown, logged: RegExp][] = [
  ["a bare string", "the disk is full", /the disk is full/],
  ["nothing at all", undefined, /failed: undefined$/],
  ["null", null, /failed: null$/],
];
for (const [what, thrown, logged] of THROWN) {
  test(`a route that throws ${what} still answers with an error that isn't cached`, async (t) => {
    const { url, said } = await serving(t, () => {
      throw thrown;
    });

    assert.deepEqual(await answerTo(url), { status: 500, cache: "no-store", body: ANSWER });
    assert.match(said[0] ?? "", logged);
  });
}
