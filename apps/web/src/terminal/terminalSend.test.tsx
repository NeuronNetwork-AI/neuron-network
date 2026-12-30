import { expect, test, vi } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import { all, box, find, openTerminal, say, texts } from "./testing/openTerminal.tsx";

const END = { type: "end", turn: 1, reply: "Hi.", tokens: 2, steps: 1, ms: 900 };

test("a message has its lines and runs of spaces joined before it is sent", async () => {
  const terminal = await openTerminal();

  await say("  one \n\n  two  ");

  expect(terminal.posted()).toEqual([{ text: "one two", model: "smol" }]);
});

test("a message of only spaces is not sent", async () => {
  const terminal = await openTerminal();

  await say("   \n ");

  expect(terminal.posted()).toEqual([]);
  expect(box().disabled).toBe(false);
});

test("a message of 500 characters is sent", async () => {
  const terminal = await openTerminal();

  await say("a".repeat(500));

  expect(terminal.posted()).toHaveLength(1);
});

test("a message of 501 characters is held back with the limit", async () => {
  const terminal = await openTerminal();

  await say("a".repeat(501));

  expect(terminal.posted()).toEqual([]);
  expect(find(".composer__hint")?.textContent).toBe("A message can be up to 500 characters.");
});

test("a second message while the first is being answered is held back", async () => {
  const terminal = await openTerminal();
  await terminal.begin("first");

  await say("second");

  expect(terminal.posted()).toHaveLength(1);
  expect(find(".composer__hint")?.textContent).toBe("Wait for the answer to your last message.");
});

test("the next message goes into the same conversation", async () => {
  const terminal = await openTerminal();
  await terminal.begin("first");
  await terminal.hear(END);

  await say("second");

  expect(terminal.posted()[1]).toEqual({ chat: "c1", text: "second" });
});

test("a conversation the server forgot is started again with the same message", async () => {
  const posts = [answer(410, { error: "gone" }), answer(200, { chat: "c2", turn: 1 })];
  const terminal = await openTerminal({ tab: { "neuron.cli.chat": "old" }, posts });

  await say("still there?");

  expect(terminal.posted()).toEqual([
    { chat: "old", text: "still there?" },
    { text: "still there?", model: "smol" },
  ]);
});

test("a server that keeps saying the conversation is gone is asked only twice", async () => {
  const gone = answer(410, { error: "gone", message: "Gone." });
  const posts = [gone, gone, answer(200, { chat: "c2", turn: 1 })];
  const terminal = await openTerminal({ tab: { "neuron.cli.chat": "old" }, posts });

  await say("hello");

  expect(terminal.posted()).toHaveLength(2);
  expect(texts(".m--error")).toEqual(["Gone."]);
});

test.for([
  {
    refusal: "a refused message shows the server's reason",
    given: answer(429, { message: "Slow down." }),
    shown: "Slow down.",
  },
  {
    refusal: "a refusal with no readable reason still says to send it again",
    given: () => new Response("<html>", { status: 500 }),
    shown: "The terminal didn't take that message. Send it again.",
  },
  {
    refusal: "a message that can't reach the server says so",
    given: () => Promise.reject(new TypeError("down")),
    shown: "The terminal can't be reached. Check your connection and send it again.",
  },
])("$refusal", async ({ given, shown }) => {
  await openTerminal({ posts: [given] });

  await say("hello");

  expect(texts(".m--error")).toEqual([shown]);
});

test("the reply is written as its words arrive, without the space it starts with", async () => {
  const terminal = await openTerminal();
  await terminal.begin();

  await terminal.hear({ type: "text", turn: 1, text: "  Once" });
  await terminal.hear({ type: "text", turn: 1, text: " upon" });

  expect(texts(".m__text")).toEqual(["Once upon"]);
});

test("an event that isn't JSON, or isn't an event, is passed over", async () => {
  const terminal = await openTerminal();
  await terminal.begin();

  await terminal.hear("not json");
  await terminal.hear("null");
  await terminal.hear({ type: "toString" });
  await terminal.hear(END);

  expect(texts(".m__text")).toEqual(["Hi."]);
});

test("a finished reply with nothing in it says there was no reply", async () => {
  const terminal = await openTerminal();
  await terminal.begin();

  await terminal.hear({ ...END, reply: "   " });

  expect(texts(".m__text")).toEqual(["(no reply)"]);
});

test("a conversation the server closed keeps its name at the top", async () => {
  const terminal = await openTerminal();
  await terminal.begin("what is this?");

  await terminal.hear({ type: "closed", message: "Stopped." });

  expect(find(".top__title")?.textContent).toBe("what is this?");
  expect(all(".top__title[hidden]")).toEqual([]);
});

test("a message waits longer than the minute the site holds it through a restart", async () => {
  const waits = vi.spyOn(AbortSignal, "timeout");
  await openTerminal();
  waits.mockClear();

  await say("hello");

  expect(waits.mock.calls).toEqual([[75_000]]);
});
