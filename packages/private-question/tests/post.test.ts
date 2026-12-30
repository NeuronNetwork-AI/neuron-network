import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { straightTo } from "../ways/straight.ts";

test("a phone too old to join two stop signals still sends, and still stops when told to", async (t) => {
  const stopped = new AbortController();
  const joining = Object.getOwnPropertyDescriptor(AbortSignal, "any")!;
  Reflect.deleteProperty(AbortSignal, "any");
  t.after(() => Object.defineProperty(AbortSignal, "any", joining));
  const sent = mock.method(globalThis, "fetch", async () => new Response('{"ok":true}'));
  t.after(() => sent.mock.restore());

  const answer = await straightTo("https://site.example")({ name: "till", body: {}, signal: stopped.signal });

  assert.deepEqual(answer, { ok: true });
  stopped.abort();
  assert.equal(sent.mock.calls[0]?.arguments[1]?.signal?.aborted, true);
});
