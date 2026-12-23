const test = require("node:test");
const assert = require("node:assert/strict");
const { openTerminal } = require("./terminal-page.cjs");
const { reply } = require("./page.cjs");

const END = { type: "end", turn: 1, reply: "Hi.", tokens: 2, steps: 1, ms: 900 };

test("a message has its lines and runs of spaces joined before it is sent", async () => {
  const page = await openTerminal();

  await page.say("  one \n\n  two  ");

  assert.equal(page.posted()[0].text, "one two");
});

test("a message of only spaces is not sent", async () => {
  const page = await openTerminal();

  await page.say("   \n ");

  assert.deepEqual([page.posted(), page.$("[data-input]").disabled], [[], false]);
});

test("a message of 500 characters is sent", async () => {
  const page = await openTerminal();

  await page.say("a".repeat(500));

  assert.equal(page.posted().length, 1);
});

test("a message of 501 characters is held back with the limit", async () => {
  const page = await openTerminal();

  await page.say("a".repeat(501));

  assert.deepEqual([page.posted(), page.$("[data-hint]").textContent], [[], "A message can be up to 500 characters."]);
});

test("a second message while the first is being answered is held back", async () => {
  const page = await openTerminal();
  await page.begin("first");

  await page.say("second");

  assert.deepEqual([page.posted().length, page.$("[data-hint]").textContent], [1, "Wait for the answer to your last message."]);
});

test("the next message goes into the same conversation", async () => {
  const page = await openTerminal();
  await page.begin("first");
  await page.hear(END);

  await page.say("second");

  assert.deepEqual(page.posted()[1], { chat: "c1", text: "second" });
});

test("a conversation the server forgot is started again with the same message", async () => {
  const answers = [reply(410, { error: "gone" }), reply(200, { chat: "c2", turn: 1 })];
  const page = await openTerminal({ session: { "neuron.cli.chat": "old" }, post: () => answers.shift() });

  await page.say("still there?");

  assert.deepEqual(page.posted(), [{ chat: "old", text: "still there?" }, { text: "still there?", model: "smol" }]);
});

test("a server that keeps saying the conversation is gone is asked only twice", async () => {
  const gone = () => reply(410, { error: "gone", message: "Gone." });
  const answers = [gone(), gone(), reply(200, { chat: "c2", turn: 1 })];
  const page = await openTerminal({ session: { "neuron.cli.chat": "old" }, post: () => answers.shift() });

  await page.say("hello");

  assert.deepEqual([page.posted().length, page.texts(".m--error")], [2, ["Gone."]]);
});

const failures = [
  ["a refused message shows the server's reason", () => reply(429, { message: "Slow down." }), "Slow down."],
  ["a refusal with no readable reason still says to send it again", () => reply(502, "<html>"), "The terminal didn't take that message. Send it again."],
  ["a message that can't reach the server says so", () => Promise.reject(new TypeError("down")), "The terminal can't be reached. Check your connection and send it again."],
];
for (const [name, post, expected] of failures) {
  test(name, async () => {
    const page = await openTerminal({ post });

    await page.say("hello");

    assert.deepEqual(page.texts(".m--error"), [expected]);
  });
}

test("the reply is written as its words arrive, without the space it starts with", async () => {
  const page = await openTerminal();
  await page.begin();

  await page.hear({ type: "text", turn: 1, text: "  Once" });
  await page.hear({ type: "text", turn: 1, text: " upon" });

  assert.deepEqual(page.texts(".m__text"), ["Once upon"]);
});

test("an event that isn't JSON is passed over", async () => {
  const page = await openTerminal();
  await page.begin();

  await page.hear("not json");
  await page.hear(END);

  assert.deepEqual(page.texts(".m__text"), ["Hi."]);
});

test("a finished reply with nothing in it says there was no reply", async () => {
  const page = await openTerminal();
  await page.begin();

  await page.hear({ ...END, reply: "   " });

  assert.deepEqual(page.texts(".m__text"), ["(no reply)"]);
});
