const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { asks, end, guests, hello, openConnected, openStory, recording, turn } = require("./story-feed.cjs");

const label = (page) => page.$("[data-status-label]").textContent;
const notes = (page) => page.$$("[data-log] .note").map((n) => n.textContent);
const bodies = (page) => page.$$("[data-log] .l__body").map((n) => n.textContent);
const recorded = (events) => (url) => (url === "recorded.json" ? reply(200, recording(events)) : reply(503, {}));

async function told(...events) {
  const page = await openStory();
  await page.send(...events);
  return page;
}

test("a feed that can't be reached plays the recorded session and says its day", async () => {
  const page = await openStory({ answer: recorded([hello(), turn(), end()]) });

  await page.drop();

  assert.deepEqual([label(page), bodies(page)], ["Replay of 2026-11-23", ['"Look up there."']]);
});

test("a recording that isn't JSON leaves the page saying it is offline", async () => {
  const page = await openStory({ answer: () => reply(200, "<html>") });

  await page.drop();

  assert.deepEqual([label(page), notes(page)], ["Offline", ["The live feed is unavailable right now, and the recording didn't load. This page keeps trying."]]);
});

test("the recording gives way to the live feed once it answers again", async () => {
  const answer = (url) => (url === "/feed/health" ? reply(200, { status: "ok" }) : reply(200, recording([hello()])));
  const page = await openStory({ answer });
  await page.drop();

  await page.intervals.at(-1).fn();

  assert.equal(page.feed.opened.length, 2);
});

test("a feed that drops after it opened says it is reconnecting", async () => {
  const page = await told(hello());

  await page.drop();

  assert.equal(label(page), "Reconnecting");
});

test("a feed that drops after a pause for an update says it is updating", async () => {
  const page = await openStory();
  let clock = 1;
  page.window.performance.now = () => clock;
  await page.send(hello());
  clock = 5000;
  await page.send({ type: "pause" });

  await page.drop();

  assert.equal(label(page), "Updating");
});

test("a reconnect to the same story keeps the lines already there", async () => {
  const page = await told(hello(), turn(), end());

  await page.send(hello({ resume: true }));

  assert.deepEqual(bodies(page), ['"Look up there."']);
});

test("a different story after a reconnect starts the log again", async () => {
  const page = await told(hello(), turn(), end());

  await page.send(hello({ run: "r2" }));

  assert.deepEqual(bodies(page), []);
});

test("a speech in progress stops at its closing quote", async () => {
  const page = await told(hello(), turn(), { type: "text", n: 1, text: '  Hi there" and then more' });

  assert.deepEqual(bodies(page), ["Hi there"]);
});

test("narration in progress stops at its first sentence", async () => {
  const page = await told(hello(), turn({ kind: "narration" }), { type: "text", n: 1, text: "The sun rose. Birds sang." });

  assert.deepEqual(bodies(page), ["The sun rose."]);
});

test("a line written again drops the words of the first try", async () => {
  const page = await told(hello(), turn(), { type: "text", n: 1, text: "Wrong words" });

  await page.send({ type: "retry", n: 1 }, { type: "text", n: 1, text: "Right" });

  assert.equal(page.$("[data-log] .l__body").textContent, "Right");
});

test("a turn the model wrote nothing for says so", async () => {
  const page = await told(hello(), turn(), { type: "pass", n: 1, who: "lily" });

  assert.deepEqual(bodies(page), ["Nothing to add this turn."]);
});

test("a turn that didn't finish says it is being written again", async () => {
  const page = await told(hello(), turn(), { type: "skip", n: 1, who: "lily" });

  assert.deepEqual(bodies(page), ["This turn didn't finish. It's being written again."]);
});

test("words for a turn the page never saw are ignored", async () => {
  const page = await told(hello(), turn(), { type: "text", n: 9, text: "stray" }, { type: "end", n: 9, who: "lily", line: "stray", slots: [1, 1], tokens: 1 });

  assert.deepEqual(bodies(page), [""]);
});

test("a question that is only spaces is not sent", async () => {
  const page = await openConnected({ greeting: hello({ asks }) });
  page.$("[data-ask-text]").value = "   ";

  page.fire(page.$("[data-ask]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-bar-note]").textContent, page.requests.length], ["Write your question first.", 0]);
});

const askFailures = [
  ["a question the server can't be reached for says it didn't go through", () => Promise.reject(new TypeError("down")), "The question didn't go through. Check your connection and send it again."],
  ["a question answered with something that isn't JSON says questions aren't taken", () => reply(502, "<html>"), "The story isn't taking questions right now. Try again in a minute."],
];
for (const [name, answer, expected] of askFailures) {
  test(name, async () => {
    const page = await openConnected({ greeting: hello({ asks }), answer });
    page.$("[data-ask-text]").value = "Why?";

    page.fire(page.$("[data-ask]"), "submit");
    await page.settle();

    assert.deepEqual([page.$("[data-bar-note]").textContent, page.$("[data-ask-send]").disabled], [expected, false]);
  });
}

test("a question the wallet doesn't sign is not sent", async () => {
  const { fakeWallet } = require("./fake-wallet.cjs");
  const wallet = fakeWallet({ signs: () => new Uint8Array([0]) });
  const page = await openConnected({ greeting: hello({ asks }), wallet, answer: () => reply(200, { sign: "ask this" }) });
  page.$("[data-ask-text]").value = "Why?";

  page.fire(page.$("[data-ask]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-bar-note]").textContent, page.requests.length], ["Nothing was sent, because the wallet didn't sign the question.", 1]);
});

test("a character with no name is not sent", async () => {
  const page = await openConnected({ greeting: hello({ guests }), answer: () => reply(200, { none: true }) });

  page.fire(page.$("[data-guest]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-bar-note]").textContent, page.requests.map((r) => r.options.method ?? "GET")], ["Give your character a name first.", ["GET"]]);
});

test("a character the server can't be reached for says it didn't go through", async () => {
  const answer = (_, options) => (options.method === "POST" ? Promise.reject(new TypeError("down")) : reply(200, { none: true }));
  const page = await openConnected({ greeting: hello({ guests }), answer });
  page.$("[data-guest-name]").value = "Mia";

  page.fire(page.$("[data-guest]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-bar-note]").textContent, page.$("[data-guest-send]").disabled], ["That didn't go through. Check your connection and try again.", false]);
});

test("a feed that takes neither characters nor questions shows no bar", async () => {
  const page = await told(hello());

  assert.deepEqual([page.$("[data-bar]").hidden, page.$$("[data-cast] .who").length], [true, 1]);
});
