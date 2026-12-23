const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

const MINUTE = 60_000;
const MESSAGE = "Updating, back in a moment";
const cloneable = (response) => ({ ...response, clone: () => response });
const down = () => cloneable(reply(503, { error: "down" }));

function pendingAnswer() {
  const held = {};
  held.promise = new Promise((resolve, reject) => Object.assign(held, { resolve, reject }));
  return held;
}

function opened({ html = "models/index.html", scripts = ["updating.js"], answer }) {
  const clock = { ms: Date.parse("2026-12-22T09:00:00Z") };
  class FakeDate extends Date {
    static now() { return clock.ms; }
  }
  const page = loadPage({ html, scripts, url: "https://neuronnetwork.dev/models/", fetch: answer, globals: { Date: FakeDate } });
  const line = () => page.$(".updating").textContent;
  return { ...page, clock, line };
}

test("the message shows once a call has waited four seconds, and goes when it answers", async () => {
  const held = pendingAnswer();
  const page = opened({ answer: () => held.promise });
  page.window.fetch("/feed/models");
  await page.settle(3999);
  const before = page.line();

  await page.settle(4000);
  const waiting = page.line();
  held.resolve(reply(200, {}));
  await page.settle();

  assert.deepEqual([before, waiting, page.line()], ["", MESSAGE, ""]);
});

test("the message shows when the site says the chain is restarting, and goes by itself a minute later", async () => {
  const page = opened({ answer: down });
  await page.window.fetch("/feed/models");
  await page.settle();
  const shown = page.line();

  page.clock.ms += MINUTE;
  await page.settle(MINUTE);

  assert.deepEqual([shown, page.line()], [MESSAGE, ""]);
});

test("a page still gets the answer it asked for, body and all", async () => {
  const page = opened({ answer: down });

  const answer = await page.window.fetch("/feed/models");

  assert.deepEqual([answer.status, await answer.json()], [503, { error: "down" }]);
});

test("a page still sees a call that fails, and the message stays away", async () => {
  const page = opened({ answer: () => Promise.reject(new TypeError("no network")) });

  await assert.rejects(page.window.fetch("/feed/models"), /no network/);

  assert.equal(page.line(), "");
});

test("a message to the model that takes long to answer isn't taken for a restart", async () => {
  const page = opened({ answer: () => pendingAnswer().promise });

  page.window.fetch("/feed/chat", { method: "post" });
  await page.settle(4000);

  assert.equal(page.line(), "");
});

test("the message is announced to screen readers", () => {
  const page = opened({ answer: down });

  assert.equal(page.$(".updating").getAttribute("role"), "status");
});

test("on the Terminal the message sits over the conversation, and elsewhere at the end of the page", () => {
  const terminal = opened({ html: "terminal/index.html", answer: down });
  const models = opened({ answer: down });

  assert.deepEqual([terminal.$(".updating").parentElement.id, models.$(".updating").parentElement.tagName], ["main", "BODY"]);
});

test("a page that loads the script twice still counts each call once", async () => {
  const held = pendingAnswer();
  const page = opened({ scripts: ["updating.js", "updating.js"], answer: () => held.promise });

  page.window.fetch("/feed/models");
  await page.settle();

  assert.deepEqual([page.requests.length, page.$$(".updating").length], [1, 1]);
});

for (const [html, src] of [["models/index.html", "../updating.js"], ["404.html", "/updating.js"]]) {
  test(`the header brings the message to ${html}`, () => {
    const page = loadPage({ html, scripts: ["chrome.js"], url: "https://neuronnetwork.dev/models/", globals: { getComputedStyle: () => ({ overflowX: "visible" }) } });

    assert.deepEqual(page.$$("head script").map((s) => s.src).filter((s) => s.endsWith("updating.js")), [src]);
  });
}
