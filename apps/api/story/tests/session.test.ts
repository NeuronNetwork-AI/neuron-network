import test from "node:test";
import assert from "node:assert/strict";
import { DONE } from "../../../../packages/lane-client/lane.cjs";
import { address } from "./fixtures/world.ts";
import type { Chain, SessionMaker } from "../ports.ts";
import { reattach } from "../session.ts";

function attached(tokens: number[]) {
  const session = { closed: 0, read: async () => ({ tokens, done: DONE.ended, nPrompt: 0 }), close: async () => { session.closed += 1; } };
  const Session = { attach: async () => session } as unknown as SessionMaker;
  const chain = { llm: {}, model: {} } as Chain;
  return { session, back: (systemIds: number[]) => reattach(Session, chain, address().toBase58(), systemIds) };
}

test("a session that starts with the story's setup is used again", async () => {
  const { session, back } = attached([1, 2, 3, 9]);
  assert.equal(await back([1, 2, 3]), session);
  assert.equal(session.closed, 0);
});

test("a session with another setup, or a shorter one, is closed and not used", async () => {
  for (const tokens of [[1, 5, 3, 9], [1, 2]]) {
    const { session, back } = attached(tokens);
    assert.equal(await back([1, 2, 3]), null);
    assert.equal(session.closed, 1);
  }
});
