import test from "node:test";
import assert from "node:assert/strict";
import { eventsOf, refusalOf, settle, terminal } from "./fake-chain.ts";
import { found } from "../../../../tests/shared/found.ts";

test("a message there is no room for in the line ends none of its reader's conversations", async () => {
  const { chats, chain } = terminal({ gated: true }, { slots: 2, running: 1, queueMax: 1, perClientChats: 1 });
  const { chat } = chats.send(null, "Hi", "1.1.1.1");
  await settle();
  chain.release();
  await settle();
  chats.send(null, "Hi", "2.2.2.2");
  chats.send(null, "Hi", "3.3.3.3");

  assert.equal(found(refusalOf(() => chats.send(null, "Hi again", "1.1.1.1"))).code, "full");

  assert.equal(chats.has(chat), true);
});

test("a page that waits hears its place again only when it moves", async () => {
  const { chats, chain, watch } = terminal({ gated: true }, { slots: 2, running: 1 });
  chats.send(null, "Hi", "1.1.1.1");
  chats.send(null, "Hi", "2.2.2.2");
  const heard = watch(chats.send(null, "Hi", "3.3.3.3").chat);
  const places = () => eventsOf("waiting", heard).map(({ ahead }) => ahead);

  chats.send(null, "Hi", "4.4.4.4");
  assert.deepEqual(places(), []);

  await settle();
  chain.release();
  await settle();
  assert.deepEqual(places(), [0]);
});

test("each session gets three tries, also after it was replaced once", async () => {
  const { chain, say } = terminal({}, { slots: 2, running: 1 });
  const { chat } = await say(null, "Hi!");
  const forgotten = () => chain.calls.filter(([call]) => call === "forget").length;
  const failUntilForgotten = async () => {
    const before = forgotten();
    chain.state.fail = 10;
    for (let tries = 1; tries <= 10; tries++) {
      await say(chat, "again");
      if (forgotten() > before) return tries;
    }
    return null;
  };

  const tries = [await failUntilForgotten(), await failUntilForgotten(), await failUntilForgotten()];

  assert.deepEqual(chain.calls.filter(([call]) => call === "forget"), [["forget", 0], ["forget", 1], ["forget", 0]]);
  assert.deepEqual(tries, [3, 3, 3]);
});
