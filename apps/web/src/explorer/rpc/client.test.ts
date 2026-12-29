import { expect, test } from "vite-plus/test";
import { reply } from "../testing/fakeNode.ts";
import { createRpc } from "./client.ts";
import type { RpcLink } from "./client.ts";
import { RpcError, unanswered, Unreachable } from "./errors.ts";
import { createGeneration } from "./generation.ts";

const link = (fetch: RpcLink["fetch"], token = ""): RpcLink => ({
  endpoint: "http://node",
  token,
  fetch,
  deadline: () => null,
});

type Sent = { headers: Record<string, string>; calls: { id: number; method: string }[] };

function recording(sent: Sent[]) {
  return async (_url: string, request: RequestInit) => {
    const calls: Sent["calls"] = [
      JSON.parse(typeof request.body === "string" ? request.body : ""),
    ].flat();
    sent.push({ headers: Object.fromEntries(new Headers(request.headers)), calls });
    return reply(200, calls.map(({ id, method }) => ({ id, result: method })).reverse());
  };
}

test("sends at most 25 calls in a request and answers in call order", async () => {
  const sent: Sent[] = [];
  const rpc = createRpc(link(recording(sent)));

  const answers = await rpc.batch(Array.from({ length: 27 }, (_, i) => [`m${i}`, []] as const));

  expect(sent.map((each) => each.calls.length)).toEqual([25, 2]);
  expect([answers[0], answers[26]]).toEqual([
    { ok: true, result: "m0" },
    { ok: true, result: "m26" },
  ]);
});

test("sends the access token only when there is one", async () => {
  const sent: Sent[] = [];

  await createRpc(link(recording(sent), "secret")).call("getSlot");
  await createRpc(link(recording(sent))).call("getSlot");

  expect(sent.map((each) => each.headers["authorization"])).toEqual(["Bearer secret", undefined]);
});

const failing = (fetch: RpcLink["fetch"]) =>
  createRpc(link(fetch))
    .call("getSlot")
    .catch((error: unknown) => error);

test("a request that gets no answer is unreachable", async () => {
  const error = await failing(async () => Promise.reject(new TypeError("down")));

  expect(error).toBeInstanceOf(Unreachable);
});

test("an HTTP error carries its status and counts as unanswered", async () => {
  const error = await failing(async () => reply(503, {}));

  expect(error).toEqual(new RpcError("The network answered HTTP 503.", 503));
  expect(unanswered(error)).toBe(true);
});

test("an error inside the answer means the network was reached", async () => {
  const error = await failing(async () =>
    reply(200, { id: 1, error: { code: -32007, message: "skipped" } }),
  );

  expect(error).toEqual(new RpcError("skipped", -32007));
  expect(unanswered(error)).toBe(false);
});

test.each([[[]], [[null, 7, "x"]], [{ id: 99, result: 1 }]])(
  "an answer of %j has no response for the call",
  async (body) => {
    const error = await failing(async () => reply(200, body));

    expect(error).toEqual(new RpcError("No response", -1));
  },
);

test("an answer from before a newer view is stale", () => {
  const generation = createGeneration();
  const older = generation.advance();

  const newer = generation.advance();

  expect(older).toThrow();
  expect(newer).not.toThrow();
});
