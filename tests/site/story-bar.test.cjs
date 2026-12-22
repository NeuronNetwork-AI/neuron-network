const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { asks, guests, hello, openConnected } = require("./story-feed.cjs");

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
