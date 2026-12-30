import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApi } from "../index.ts";
import type { Feature } from "../index.ts";

const failsAtOnce: Feature = async (app) => {
  app.post("/feed/fails", {
    onRequest: async () => {
      throw new Error("the count of calls went away");
    },
  }, async () => ({}));
};

test("a failure before the body has arrived is answered and logged", { timeout: 5000 }, async (t) => {
  const said: string[] = [];
  const api = createApi({ features: [failsAtOnce], log: (line) => said.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const caller = net.connect((server.address() as AddressInfo).port, "127.0.0.1");
  t.after(() => {
    caller.destroy();
    server.close();
    server.closeAllConnections();
  });

  caller.write('POST /feed/fails HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{"a":');
  const answer = await new Promise<Buffer>((resolve) => caller.once("data", resolve));

  assert.match(answer.toString(), /^HTTP\/1\.1 500 /);
  assert.match(said[0] ?? "", /^POST \/feed\/fails failed: Error: the count of calls went away/);
});
